import { Test, TestingModule } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  NotFoundException,
} from '@nestjs/common';
import { OutletService } from './outlet.service';
import { Outlet } from './outlet.entity';
import { Tenant } from '../tenant/tenant.entity';
import { AuditService } from '../audit/audit.service';
import { FinanceAccountService } from '../finance/services/finance-account.service';

describe('OutletService', () => {
  let service: OutletService;

  const mockTenant = {
    id: 'tenant-1',
    maxOutlets: 2,
  };

  const mockOutlet: Partial<Outlet> = {
    id: 'outlet-1',
    tenantId: 'tenant-1',
    name: 'Main Branch',
    code: 'MAIN',
    address: 'Jl. Sudirman No. 1',
    phone: '+628123456789',
    email: 'main@outlet.test',
    status: 'ACTIVE',
  };

  const mockRepo = {
    find: jest.fn(),
    findOne: jest.fn(),
    count: jest.fn(),
    create: jest.fn(),
    save: jest.fn(),
  };

  const mockTenantRepo = {
    findOne: jest.fn(),
  };

  const mockAuditService = {
    record: jest.fn().mockResolvedValue(undefined),
  };

  const mockFinanceAccountService = {
    ensureOutletCashAccount: jest.fn().mockResolvedValue({ id: 'acc-1' }),
    ensureOutletQrisAccount: jest.fn().mockResolvedValue({ id: 'acc-2' }),
    getOutletAccounts: jest.fn().mockResolvedValue([]),
    deactivateOutletAccounts: jest.fn().mockResolvedValue(undefined),
  };

  beforeEach(async () => {
    jest.clearAllMocks();
    mockTenantRepo.findOne.mockResolvedValue(mockTenant);
    mockRepo.count.mockResolvedValue(0);
    mockFinanceAccountService.getOutletAccounts.mockResolvedValue([]);

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        OutletService,
        { provide: getRepositoryToken(Outlet), useValue: mockRepo },
        { provide: getRepositoryToken(Tenant), useValue: mockTenantRepo },
        { provide: AuditService, useValue: mockAuditService },
        { provide: FinanceAccountService, useValue: mockFinanceAccountService },
      ],
    }).compile();

    service = module.get<OutletService>(OutletService);
  });

  describe('findForTenant', () => {
    it('returns outlet when it belongs to the tenant', async () => {
      mockRepo.findOne.mockResolvedValue(mockOutlet);

      const result = await service.findForTenant('tenant-1', 'outlet-1');

      expect(result).toEqual(mockOutlet);
      expect(mockRepo.findOne).toHaveBeenCalledWith({
        where: { id: 'outlet-1', tenantId: 'tenant-1' },
      });
    });

    it('returns null when outlet belongs to a different tenant', async () => {
      mockRepo.findOne.mockResolvedValue(null);

      const result = await service.findForTenant('tenant-2', 'outlet-1');

      expect(result).toBeNull();
    });
  });

  describe('findAll', () => {
    it('returns all outlets for the tenant ordered by createdAt', async () => {
      mockRepo.find.mockResolvedValue([mockOutlet]);

      const result = await service.findAll('tenant-1');

      expect(result).toEqual([mockOutlet]);
      expect(mockRepo.find).toHaveBeenCalledWith({
        where: { tenantId: 'tenant-1', status: 'ACTIVE' },
        order: { createdAt: 'ASC' },
      });
    });
  });

  describe('findById', () => {
    it('returns outlet if found', async () => {
      mockRepo.findOne.mockResolvedValue(mockOutlet);

      const result = await service.findById('tenant-1', 'outlet-1');

      expect(result).toEqual(mockOutlet);
    });

    it('throws NotFoundException if outlet not found', async () => {
      mockRepo.findOne.mockResolvedValue(null);

      await expect(service.findById('tenant-1', 'nonexistent')).rejects.toThrow(
        NotFoundException,
      );
    });
  });

  describe('create', () => {
    it('creates outlet with provided code', async () => {
      mockRepo.findOne.mockResolvedValue(null); // No duplicate
      mockRepo.create.mockReturnValue({ ...mockOutlet, code: 'CUSTOM' });
      mockRepo.save.mockResolvedValue({ ...mockOutlet, code: 'CUSTOM' });

      const result = await service.create('tenant-1', 'user-1', {
        name: 'Custom Branch',
        code: 'CUSTOM',
        address: 'Jl. Thamrin',
        phone: '+6281111111',
        email: 'custom@outlet.test',
      });

      expect(result.code).toBe('CUSTOM');
      expect(mockRepo.create).toHaveBeenCalledWith(
        expect.objectContaining({ email: 'custom@outlet.test' }),
      );
      expect(mockAuditService.record).toHaveBeenCalledWith(
        expect.objectContaining({
          action: 'OUTLET_CREATED',
          tenantId: 'tenant-1',
          actorId: 'user-1',
        }),
      );
    });

    it('throws ConflictException when custom code already exists', async () => {
      mockRepo.findOne.mockResolvedValue(mockOutlet); // Code exists

      await expect(
        service.create('tenant-1', 'user-1', {
          name: 'Main Branch 2',
          code: 'MAIN',
        }),
      ).rejects.toThrow(ConflictException);
    });

    it('auto-generates code if not provided', async () => {
      mockRepo.findOne.mockResolvedValue(null); // Candidate is free
      mockRepo.create.mockImplementation(
        (data: Partial<Outlet>) => data as Outlet,
      );
      mockRepo.save.mockImplementation((data: Outlet) =>
        Promise.resolve({ ...data, id: data.id ?? 'new-id' }),
      );

      const result = await service.create('tenant-1', 'user-1', {
        name: 'Cabang Baru',
      });

      expect(result.code).toBe('CABANG');
      expect(mockAuditService.record).toHaveBeenCalled();
    });

    it('throws ForbiddenException when outlet quota is reached', async () => {
      mockTenantRepo.findOne.mockResolvedValue({
        id: 'tenant-1',
        maxOutlets: 2,
      });
      mockRepo.count.mockResolvedValue(2);

      await expect(
        service.create('tenant-1', 'user-1', { name: 'Branch 3' }),
      ).rejects.toThrow(ForbiddenException);
    });

    it('throws NotFoundException when tenant is not found', async () => {
      mockTenantRepo.findOne.mockResolvedValue(null);

      await expect(
        service.create('tenant-1', 'user-1', { name: 'Branch 1' }),
      ).rejects.toThrow(NotFoundException);
    });
  });

  describe('getQuota', () => {
    it('returns quota info for tenant', async () => {
      mockTenantRepo.findOne.mockResolvedValue({
        id: 'tenant-1',
        maxOutlets: 3,
      });
      mockRepo.count.mockResolvedValue(1);

      const result = await service.getQuota('tenant-1');
      expect(result).toEqual({
        max: 3,
        used: 1,
        remaining: 2,
      });
    });
  });

  describe('update', () => {
    it('updates outlet successfully', async () => {
      mockRepo.findOne.mockResolvedValue({ ...mockOutlet });
      mockRepo.save.mockImplementation((data: Outlet) => Promise.resolve(data));

      const result = await service.update('tenant-1', 'user-1', 'outlet-1', {
        name: 'Updated Name',
        phone: '+6289999999',
      });

      expect(result.name).toBe('Updated Name');
      expect(result.phone).toBe('+6289999999');
      expect(mockAuditService.record).toHaveBeenCalledWith(
        expect.objectContaining({
          action: 'OUTLET_UPDATED',
        }),
      );
    });

    it('sets and clears email', async () => {
      mockRepo.findOne.mockResolvedValue({ ...mockOutlet });
      mockRepo.save.mockImplementation((data: Outlet) => Promise.resolve(data));

      const updated = await service.update('tenant-1', 'user-1', 'outlet-1', {
        email: 'new@outlet.test',
      });
      expect(updated.email).toBe('new@outlet.test');

      mockRepo.findOne.mockResolvedValue({ ...mockOutlet });
      const cleared = await service.update('tenant-1', 'user-1', 'outlet-1', {
        email: null,
        phone: null,
      });
      expect(cleared.email).toBeNull();
      expect(cleared.phone).toBeNull();
      expect(cleared.address).toBe('Jl. Sudirman No. 1');
    });

    it('throws ConflictException if updated code already exists on another outlet', async () => {
      mockRepo.findOne
        .mockResolvedValueOnce({ ...mockOutlet, id: 'outlet-1', code: 'OLD' }) // findById
        .mockResolvedValueOnce({ ...mockOutlet, id: 'outlet-2', code: 'NEW' }); // duplicate check

      await expect(
        service.update('tenant-1', 'user-1', 'outlet-1', {
          code: 'NEW',
        }),
      ).rejects.toThrow(ConflictException);
    });
  });

  describe('delete', () => {
    it('marks outlet status as INACTIVE, deactivates accounts, and creates audit log when balances are zero', async () => {
      const existing = { ...mockOutlet, status: 'ACTIVE' } as Outlet;
      mockRepo.count.mockResolvedValue(2);
      mockRepo.findOne.mockResolvedValue(existing);
      mockRepo.save.mockImplementation((data: Outlet) => Promise.resolve(data));
      mockFinanceAccountService.getOutletAccounts.mockResolvedValue([
        { id: 'acc-1', accountName: 'Kas Laci Kasir', currentBalance: 0 },
        { id: 'acc-2', accountName: 'Saldo QRIS', currentBalance: 0 },
      ]);

      await service.delete('tenant-1', 'user-1', 'outlet-1');

      expect(existing.status).toBe('INACTIVE');
      expect(
        mockFinanceAccountService.deactivateOutletAccounts,
      ).toHaveBeenCalledWith('tenant-1', 'outlet-1');
      expect(mockRepo.save).toHaveBeenCalledWith(
        expect.objectContaining({ status: 'INACTIVE' }),
      );
      expect(mockAuditService.record).toHaveBeenCalledWith(
        expect.objectContaining({
          action: 'OUTLET_DELETED',
        }),
      );
    });

    it('throws BadRequestException if outlet still has remaining active account balance', async () => {
      const existing = { ...mockOutlet, status: 'ACTIVE' } as Outlet;
      mockRepo.count.mockResolvedValue(2);
      mockRepo.findOne.mockResolvedValue(existing);
      mockFinanceAccountService.getOutletAccounts.mockResolvedValue([
        { id: 'acc-1', accountName: 'Kas Laci Kasir', currentBalance: 500000 },
        { id: 'acc-2', accountName: 'Saldo QRIS', currentBalance: 1200000 },
      ]);

      await expect(
        service.delete('tenant-1', 'user-1', 'outlet-1'),
      ).rejects.toThrow(BadRequestException);

      expect(
        mockFinanceAccountService.deactivateOutletAccounts,
      ).not.toHaveBeenCalled();
      expect(mockRepo.save).not.toHaveBeenCalled();
    });

    it('throws BadRequestException if attempting to delete the last active outlet', async () => {
      mockRepo.count.mockResolvedValue(1);

      await expect(
        service.delete('tenant-1', 'user-1', 'outlet-1'),
      ).rejects.toThrow(BadRequestException);
    });
  });
});
