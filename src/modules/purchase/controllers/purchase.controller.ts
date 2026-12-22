import { ApiTags } from '@nestjs/swagger';
import {
  Body,
  Controller,
  Delete,
  Get,
  NotFoundException,
  Param,
  ParseUUIDPipe,
  Post,
  Put,
  Query,
} from '@nestjs/common';
import { PurchaseService } from '../services/purchase.service';
import {
  CreatePurchaseDto,
  CreatePurchasePaymentDto,
  QueryPurchaseDto,
  ReceivePurchaseDto,
  UpdatePurchaseDto,
} from '../dto/purchase.dto';
import { CurrentUser } from '../../../common/decorators/current-user.decorator';
import { Permissions } from '../../../common/decorators/permissions.decorator';
import { User } from '../../user/user.entity';
import {
  isTenantWideUser,
  resolveEffectiveOutletId,
} from '../../../common/utils/outlet-scoping.util';

@ApiTags('Purchases')
@Controller('purchases')
export class PurchaseController {
  constructor(private readonly purchaseService: PurchaseService) {}

  @Get()
  @Permissions('inventory.read', 'purchase.read')
  async findAll(@CurrentUser() user: User, @Query() query: QueryPurchaseDto) {
    const effectiveOutletId = resolveEffectiveOutletId(user, query.outletId);
    const result = await this.purchaseService.findAll(user.tenantId, {
      ...query,
      outletId: effectiveOutletId,
    });
    return {
      success: true,
      message: 'Purchases retrieved successfully',
      ...result,
    };
  }

  @Get(':id')
  @Permissions('inventory.read', 'purchase.read')
  async findById(
    @CurrentUser() user: User,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    const data = await this.purchaseService.findById(user.tenantId, id);
    if (!isTenantWideUser(user)) {
      const permitted = new Set<string>();
      if (user.outletId) permitted.add(user.outletId);
      if (user.assignedOutlets) {
        user.assignedOutlets.forEach((o) => permitted.add(o.id));
      }
      if (data.outletId && !permitted.has(data.outletId)) {
        throw new NotFoundException({
          success: false,
          message: 'Purchase not found',
          code: 'PURCHASE_NOT_FOUND',
        });
      }
    }
    return {
      success: true,
      message: 'Purchase retrieved successfully',
      data,
    };
  }

  @Post()
  @Permissions('inventory.create', 'purchase.create')
  async create(@CurrentUser() user: User, @Body() dto: CreatePurchaseDto) {
    const effectiveOutletId = dto.outletId ?? user.outletId ?? undefined;
    const data = await this.purchaseService.create(user.tenantId, user.id, {
      ...dto,
      outletId: effectiveOutletId,
    });
    return {
      success: true,
      message: 'Purchase created successfully as DRAFT',
      data,
    };
  }

  @Put(':id')
  @Permissions('inventory.update', 'purchase.update')
  async update(
    @CurrentUser() user: User,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdatePurchaseDto,
  ) {
    const data = await this.purchaseService.update(
      user.tenantId,
      id,
      user.id,
      dto,
    );
    return {
      success: true,
      message: 'Purchase updated successfully',
      data,
    };
  }

  @Delete(':id')
  @Permissions('inventory.delete', 'purchase.delete')
  async delete(
    @CurrentUser() user: User,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    const result = await this.purchaseService.delete(
      user.tenantId,
      id,
      user.id,
    );
    return result;
  }

  @Post(':id/receive')
  @Permissions('inventory.update', 'purchase.receive')
  async receive(
    @CurrentUser() user: User,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: ReceivePurchaseDto,
  ) {
    const data = await this.purchaseService.receive(
      user.tenantId,
      id,
      user.id,
      dto,
    );
    return {
      success: true,
      message:
        'Purchase goods received, stock incremented, and unit cost updated successfully',
      data,
    };
  }

  @Post(':id/payments')
  @Permissions('inventory.update', 'purchase.update')
  async createPayment(
    @CurrentUser() user: User,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: CreatePurchasePaymentDto,
  ) {
    const data = await this.purchaseService.createPayment(
      user.tenantId,
      id,
      user.id,
      dto,
    );
    return {
      success: true,
      message: 'Pembayaran hutang pembelian berhasil dicatat.',
      data,
    };
  }

  @Get(':id/payments')
  @Permissions('inventory.read', 'purchase.read')
  async getPayments(
    @CurrentUser() user: User,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    const data = await this.purchaseService.getPayments(user.tenantId, id);
    return {
      success: true,
      message: 'Riwayat pembayaran pembelian berhasil diambil.',
      data,
    };
  }
}
