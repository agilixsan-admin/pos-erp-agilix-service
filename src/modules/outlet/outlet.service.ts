import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
  Optional,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { Outlet } from './outlet.entity';
import { Tenant } from '../tenant/tenant.entity';
import { AuditService } from '../audit/audit.service';
import { FinanceAccountService } from '../finance/services/finance-account.service';
import { CreateOutletDto, UpdateOutletDto } from './dto/outlet.dto';

@Injectable()
export class OutletService {
  constructor(
    @InjectRepository(Outlet)
    private readonly outlets: Repository<Outlet>,
    @InjectRepository(Tenant)
    private readonly tenants: Repository<Tenant>,
    private readonly auditService: AuditService,
    @Optional()
    private readonly financeAccountService?: FinanceAccountService,
  ) {}

  findForTenant(tenantId: string, outletId: string) {
    return this.outlets.findOne({ where: { id: outletId, tenantId } });
  }

  async getQuota(tenantId: string) {
    const tenant = await this.tenants.findOne({ where: { id: tenantId } });
    const max = tenant?.maxOutlets ?? 1;
    const used = await this.outlets.count({
      where: { tenantId, status: 'ACTIVE' },
    });
    return {
      max,
      used,
      remaining: Math.max(0, max - used),
    };
  }

  async findAll(tenantId: string): Promise<Outlet[]> {
    return this.outlets.find({
      where: { tenantId, status: 'ACTIVE' },
      order: { createdAt: 'ASC' },
    });
  }

  async findById(tenantId: string, id: string): Promise<Outlet> {
    const outlet = await this.outlets.findOne({
      where: { id, tenantId },
    });
    if (!outlet) {
      throw new NotFoundException({
        success: false,
        message: 'Outlet not found',
        code: 'OUTLET_NOT_FOUND',
      });
    }
    return outlet;
  }

  async create(
    tenantId: string,
    actorId: string,
    dto: CreateOutletDto,
  ): Promise<Outlet> {
    const tenant = await this.tenants.findOne({ where: { id: tenantId } });
    if (!tenant) {
      throw new NotFoundException({
        success: false,
        message: 'Tenant not found',
        code: 'TENANT_NOT_FOUND',
      });
    }

    const activeCount = await this.outlets.count({
      where: { tenantId, status: 'ACTIVE' },
    });

    const maxOutlets = tenant.maxOutlets ?? 1;
    if (activeCount >= maxOutlets) {
      throw new ForbiddenException({
        success: false,
        message: `Batas kuota cabang telah tercapai (${activeCount}/${maxOutlets}). Silakan tambah kuota cabang di Agilix Console.`,
        code: 'OUTLET_LIMIT_REACHED',
      });
    }

    let code: string;

    if (dto.code) {
      code = dto.code.trim().toUpperCase();
      const existing = await this.outlets.findOne({
        where: { tenantId, code },
      });
      if (existing) {
        throw new ConflictException({
          success: false,
          message: 'Outlet code already exists for this tenant',
          code: 'OUTLET_CODE_EXISTS',
        });
      }
    } else {
      code = await this.generateUniqueCode(tenantId, dto.name);
    }

    const outlet = this.outlets.create({
      tenantId,
      name: dto.name.trim(),
      code,
      address: dto.address?.trim() ?? null,
      phone: dto.phone?.trim() ?? null,
      email: dto.email || null,
      status: 'ACTIVE',
    });

    const saved = await this.outlets.save(outlet);

    // Otomatis buat akun Kas Laci Kasir & QRIS untuk outlet baru
    if (this.financeAccountService) {
      try {
        await this.financeAccountService.ensureOutletCashAccount(
          tenantId,
          saved.id,
        );
        await this.financeAccountService.ensureOutletQrisAccount(
          tenantId,
          saved.id,
        );
      } catch {
        // Abaikan jika akun kas sudah ada / dalam proses migrasi
      }
    }

    await this.auditService.record({
      action: 'OUTLET_CREATED',
      tenantId,
      actorType: 'USER',
      actorId,
      metadata: {
        outletId: saved.id,
        name: saved.name,
        code: saved.code,
      },
    });

    return saved;
  }

  async update(
    tenantId: string,
    actorId: string,
    id: string,
    dto: UpdateOutletDto,
  ): Promise<Outlet> {
    const outlet = await this.findById(tenantId, id);

    if (dto.code && dto.code.trim().toUpperCase() !== outlet.code) {
      const code = dto.code.trim().toUpperCase();
      const duplicate = await this.outlets.findOne({
        where: { tenantId, code },
      });
      if (duplicate && duplicate.id !== id) {
        throw new ConflictException({
          success: false,
          message: 'Outlet code already exists for this tenant',
          code: 'OUTLET_CODE_EXISTS',
        });
      }
      outlet.code = code;
    }

    if (dto.name !== undefined) {
      outlet.name = dto.name.trim();
    }
    if (dto.address !== undefined) {
      outlet.address = dto.address ? dto.address.trim() : null;
    }
    if (dto.phone !== undefined) {
      outlet.phone = dto.phone ? dto.phone.trim() : null;
    }
    if (dto.email !== undefined) {
      outlet.email = dto.email || null;
    }
    if (dto.status !== undefined) {
      outlet.status = dto.status;
    }

    const updated = await this.outlets.save(outlet);

    await this.auditService.record({
      action: 'OUTLET_UPDATED',
      tenantId,
      actorType: 'USER',
      actorId,
      metadata: {
        outletId: updated.id,
        name: updated.name,
        status: updated.status,
      },
    });

    return updated;
  }

  async delete(tenantId: string, actorId: string, id: string): Promise<void> {
    const activeCount = await this.outlets.count({
      where: { tenantId, status: 'ACTIVE' },
    });

    if (activeCount <= 1) {
      throw new BadRequestException({
        success: false,
        message: 'Cannot delete the last remaining active outlet',
        code: 'CANNOT_DELETE_LAST_OUTLET',
      });
    }

    const outlet = await this.findById(tenantId, id);

    // Verifikasi saldo kas & QRIS cabang wajib Rp 0 sebelum dihapus
    if (this.financeAccountService) {
      const accounts = await this.financeAccountService.getOutletAccounts(
        tenantId,
        id,
      );
      const accountsWithBalance = accounts.filter(
        (a) => Math.abs(Number(a.currentBalance || 0)) > 0,
      );

      if (accountsWithBalance.length > 0) {
        const total = accountsWithBalance.reduce(
          (sum, a) => sum + Number(a.currentBalance || 0),
          0,
        );
        throw new BadRequestException({
          success: false,
          message: `Tidak dapat menghapus cabang. Masih terdapat sisa saldo sebesar Rp ${total.toLocaleString('id-ID')} pada akun kas/QRIS cabang ini. Harap transfer seluruh saldo sebelum menghapus cabang.`,
          code: 'OUTLET_HAS_REMAINING_BALANCE',
          data: {
            totalBalance: total,
            accounts: accountsWithBalance.map((a) => ({
              id: a.id,
              name: a.accountName,
              type: a.accountType,
              balance: Number(a.currentBalance || 0),
            })),
          },
        });
      }

      // Arsipkan (nonaktifkan) seluruh akun kas/QRIS cabang yang sudah bersaldo Rp 0
      await this.financeAccountService.deactivateOutletAccounts(tenantId, id);
    }

    outlet.status = 'INACTIVE';
    await this.outlets.save(outlet);

    await this.auditService.record({
      action: 'OUTLET_DELETED',
      tenantId,
      actorType: 'USER',
      actorId,
      metadata: {
        outletId: id,
        name: outlet.name,
      },
    });
  }

  private async generateUniqueCode(
    tenantId: string,
    name: string,
  ): Promise<string> {
    const base =
      name
        .toUpperCase()
        .replace(/[^A-Z0-9]/g, '')
        .slice(0, 6) || 'OUTLET';

    let candidate = base;
    let counter = 1;
    while (
      await this.outlets.findOne({ where: { tenantId, code: candidate } })
    ) {
      counter++;
      candidate = `${base}-${counter}`;
    }
    return candidate;
  }
}
