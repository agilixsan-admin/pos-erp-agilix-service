import { ConfigService } from '@nestjs/config';
import { DataSource } from 'typeorm';
import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  NotFoundException,
  UnauthorizedException,
} from '@nestjs/common';
import { WebhookService } from './webhook.service';
import { AuditService } from '../audit/audit.service';
import { ExternalCommand } from './external-command.entity';
import { Tenant } from '../tenant/tenant.entity';
import { Outlet } from '../outlet/outlet.entity';
import { PosSettings } from '../settings/entities/pos-settings.entity';
import { TenantStatus } from '../tenant/tenant-status.enum';
import { Role } from '../rbac/role.entity';
import { User } from '../user/user.entity';
import { UserInvitation } from '../user/entities/user-invitation.entity';
import { ConsoleWebhookDto } from './console-webhook.dto';
import { AuditLog } from '../audit/audit-log.entity';
import * as bcrypt from 'bcryptjs';
import * as crypto from 'crypto';

describe('WebhookService', () => {
  jest.setTimeout(20000);
  const apiKey = 'test-console-api-key';
  const frontendUrl = 'https://saji.example.com/';

  const mockAuditRecord = jest.fn().mockResolvedValue(undefined);
  const mockAuditService = {
    record: mockAuditRecord,
  } as unknown as AuditService;

  const mockConfigService = {
    get: jest.fn((key: string) => {
      if (key === 'console.apiKey') return apiKey;
      if (key === 'app.frontendUrl') return frontendUrl;
      return undefined;
    }),
  } as unknown as ConfigService;

  beforeEach(() => {
    jest.clearAllMocks();
  });

  describe('API Key verification', () => {
    it('throws UnauthorizedException when apiKey is missing', async () => {
      const mockTransaction = jest.fn();
      const dataSource = {
        transaction: mockTransaction,
      } as unknown as DataSource;
      const service = new WebhookService(
        dataSource,
        mockConfigService,
        mockAuditService,
      );

      const payload: ConsoleWebhookDto = {
        event: 'tenant.locked',
        eventId: 'evt-1',
        timestamp: new Date().toISOString(),
        data: { tenantId: 'tenant-1' },
      };

      await expect(service.process(payload, undefined)).rejects.toThrow(
        UnauthorizedException,
      );
      expect(mockTransaction).not.toHaveBeenCalled();
    });

    it('throws UnauthorizedException when apiKey is incorrect', async () => {
      const mockTransaction = jest.fn();
      const dataSource = {
        transaction: mockTransaction,
      } as unknown as DataSource;
      const service = new WebhookService(
        dataSource,
        mockConfigService,
        mockAuditService,
      );

      const payload: ConsoleWebhookDto = {
        event: 'tenant.locked',
        eventId: 'evt-1',
        timestamp: new Date().toISOString(),
        data: { tenantId: 'tenant-1' },
      };

      await expect(service.process(payload, 'wrong-key')).rejects.toThrow(
        UnauthorizedException,
      );
      expect(mockTransaction).not.toHaveBeenCalled();
    });
  });

  describe('Payload and event validation', () => {
    it('throws BadRequestException for unsupported event types', async () => {
      const mockTransaction = jest.fn();
      const dataSource = {
        transaction: mockTransaction,
      } as unknown as DataSource;
      const service = new WebhookService(
        dataSource,
        mockConfigService,
        mockAuditService,
      );

      const payload: ConsoleWebhookDto = {
        event: 'unknown.event',
        eventId: 'evt-1',
        timestamp: new Date().toISOString(),
        data: { tenantId: 'tenant-1' },
      };

      await expect(service.process(payload, apiKey)).rejects.toThrow(
        BadRequestException,
      );
      expect(mockTransaction).not.toHaveBeenCalled();
    });

    it('throws BadRequestException when tenantId is missing from data', async () => {
      const dataSource = { transaction: jest.fn() } as unknown as DataSource;
      const service = new WebhookService(
        dataSource,
        mockConfigService,
        mockAuditService,
      );

      const payload: ConsoleWebhookDto = {
        event: 'tenant.locked',
        eventId: 'evt-1',
        timestamp: new Date().toISOString(),
        data: {},
      };

      await expect(service.process(payload, apiKey)).rejects.toThrow(
        BadRequestException,
      );
    });
  });

  describe('Idempotency', () => {
    it('returns success and skips processing when event was already processed', async () => {
      const commandRepo = {
        findOne: jest.fn().mockResolvedValue({
          id: 'cmd-1',
          eventId: 'evt-duplicate',
          status: 'PROCESSED',
        }),
      };

      const manager = {
        getRepository: jest.fn().mockReturnValue(commandRepo),
      };

      const dataSource = {
        transaction: jest.fn((cb: (m: typeof manager) => Promise<unknown>) =>
          cb(manager),
        ),
      } as unknown as DataSource;

      const service = new WebhookService(
        dataSource,
        mockConfigService,
        mockAuditService,
      );

      const payload: ConsoleWebhookDto = {
        event: 'tenant.locked',
        eventId: 'evt-duplicate',
        timestamp: new Date().toISOString(),
        data: { tenantId: 'tenant-1' },
      };

      const result = await service.process(payload, apiKey);

      expect(result).toEqual({
        success: true,
        message: 'Event already processed',
      });
      expect(commandRepo.findOne).toHaveBeenCalledWith({
        where: { eventId: 'evt-duplicate' },
      });
      expect(mockAuditRecord).not.toHaveBeenCalled();
    });
  });

  describe('tenant.created', () => {
    it('provisions new tenant, initial outlets, and default PosSettings atomically', async () => {
      const tenantRepo = {
        findOne: jest.fn().mockResolvedValue(null),
        create: jest.fn((dto: Partial<Tenant>) => ({ ...dto })),
        save: jest.fn((entity: Partial<Tenant>) => Promise.resolve(entity)),
      };
      const outletRepo = {
        create: jest.fn((dto: Partial<Outlet>) => ({ ...dto, id: 'outlet-1' })),
        save: jest.fn((entities: Partial<Outlet>[]) =>
          Promise.resolve(
            entities.map((e, idx) => ({ ...e, id: `outlet-${idx + 1}` })),
          ),
        ),
      };
      const roleRepo = {
        findOne: jest.fn().mockResolvedValue(null),
        create: jest.fn((dto: Partial<Role>) => ({
          ...dto,
          id: 'role-owner-1',
        })),
        save: jest.fn((entity: Partial<Role>) =>
          Promise.resolve({ ...entity, id: 'role-owner-1' }),
        ),
      };
      const userRepo = {
        findOne: jest.fn().mockResolvedValue(null),
        create: jest.fn((dto: Partial<User>) => ({
          ...dto,
          id: 'user-owner-1',
        })),
        save: jest.fn((entity: Partial<User>) =>
          Promise.resolve({ ...entity, id: 'user-owner-1' }),
        ),
      };
      const settingsRepo = {
        findOne: jest.fn().mockResolvedValue(null),
        create: jest.fn((dto: Partial<PosSettings>) => ({ ...dto })),
        save: jest.fn((entity: Partial<PosSettings>) =>
          Promise.resolve(entity),
        ),
      };
      const commandRepo = {
        findOne: jest.fn().mockResolvedValue(null),
        create: jest.fn((dto: Partial<ExternalCommand>) => ({ ...dto })),
        save: jest.fn((entity: Partial<ExternalCommand>) =>
          Promise.resolve(entity),
        ),
      };
      const invitationRepo = {
        create: jest.fn((dto: Partial<UserInvitation>) => ({ ...dto })),
        save: jest.fn((entity: Partial<UserInvitation>) =>
          Promise.resolve(entity),
        ),
      };

      const manager = {
        getRepository: jest.fn((entityClass: unknown) => {
          if (entityClass === Tenant) return tenantRepo;
          if (entityClass === Outlet) return outletRepo;
          if (entityClass === Role) return roleRepo;
          if (entityClass === User) return userRepo;
          if (entityClass === UserInvitation) return invitationRepo;
          if (entityClass === PosSettings) return settingsRepo;
          if (entityClass === ExternalCommand) return commandRepo;
          throw new Error('Unknown entity');
        }),
      };

      const dataSource = {
        transaction: jest.fn((cb: (m: typeof manager) => Promise<unknown>) =>
          cb(manager),
        ),
      } as unknown as DataSource;

      const service = new WebhookService(
        dataSource,
        mockConfigService,
        mockAuditService,
      );

      const payload: ConsoleWebhookDto = {
        event: 'tenant.created',
        eventId: 'evt-created-1',
        timestamp: new Date().toISOString(),
        data: {
          tenantId: 'tenant-new-1',
          businessName: 'Coffee Hub',
          ownerName: 'Budi',
          ownerEmail: 'budi@coffee.com',
          ownerPhone: '+62812345678',
          planType: 'PRO',
          outletCount: 2,
          expiryDate: '2026-12-31T23:59:59.000Z',
        },
      };

      const result = await service.process(payload, apiKey);

      expect(result).toEqual({
        success: true,
        message: 'Event processed successfully',
        data: {
          ownerSetupUrl: expect.stringContaining(
            'https://saji.example.com/auth/set-password?token=',
          ) as unknown,
          expiresAt: expect.any(String) as unknown,
        },
      });
      expect(invitationRepo.save).toHaveBeenCalledTimes(1);

      // Verifies Tenant creation
      expect(tenantRepo.create).toHaveBeenCalledWith(
        expect.objectContaining({
          id: 'tenant-new-1',
          businessName: 'Coffee Hub',
          status: TenantStatus.ACTIVE,
          maxOutlets: 2,
        }),
      );
      expect(tenantRepo.save).toHaveBeenCalled();

      // Verifies Outlets creation is not done automatically (0 outlets initially)
      expect(outletRepo.save).not.toHaveBeenCalled();

      // Verifies PosSettings creation
      expect(settingsRepo.create).toHaveBeenCalledWith(
        expect.objectContaining({
          tenantId: 'tenant-new-1',
          outletId: null,
          taxEnabled: false,
          taxRate: 0,
          cashEnabled: true,
          qrisEnabled: true,
        }),
      );
      expect(settingsRepo.save).toHaveBeenCalled();

      // Verifies Owner User creation for POS login
      expect(userRepo.save).toHaveBeenCalledWith(
        expect.objectContaining({
          tenantId: 'tenant-new-1',
          email: 'budi@coffee.com',
          name: 'Budi',
          outletId: null,
          roleId: null,
          isSuperAdmin: true,
          status: 'ACTIVE',
        }),
      );

      // Verifies Command status & Audit log
      expect(commandRepo.save).toHaveBeenCalledWith(
        expect.objectContaining({
          eventId: 'evt-created-1',
          status: 'PROCESSED',
        }),
      );
      expect(mockAuditRecord).toHaveBeenCalledWith(
        expect.objectContaining({
          action: 'tenant.created',
          tenantId: 'tenant-new-1',
          actorType: 'CONSOLE',
        }),
        manager,
      );
    });

    describe('owner password setup invitation', () => {
      const basePayload = (eventId: string): ConsoleWebhookDto => ({
        event: 'tenant.created',
        eventId,
        timestamp: new Date().toISOString(),
        data: {
          tenantId: 'tenant-owner-1',
          businessName: 'Warung Saji',
          ownerName: 'Siti',
          ownerEmail: 'siti@saji.id',
          planType: 'PRO',
          outletCount: 1,
          initialPassword: 'Password123!',
        },
      });

      const buildService = (existingUser: Partial<User> | null) => {
        const tenantRepo = {
          findOne: jest.fn().mockResolvedValue(null),
          create: jest.fn((dto: Partial<Tenant>) => ({ ...dto })),
          save: jest.fn((entity: Partial<Tenant>) => Promise.resolve(entity)),
        };
        const userRepo = {
          findOne: jest.fn().mockResolvedValue(existingUser),
          create: jest.fn((dto: Partial<User>) => ({ ...dto })),
          save: jest.fn((entity: Partial<User>) =>
            Promise.resolve({ ...entity, id: 'user-owner-42' }),
          ),
        };
        const settingsRepo = {
          findOne: jest.fn().mockResolvedValue(null),
          create: jest.fn((dto: Partial<PosSettings>) => ({ ...dto })),
          save: jest.fn((entity: Partial<PosSettings>) =>
            Promise.resolve(entity),
          ),
        };
        const commandRepo = {
          findOne: jest.fn().mockResolvedValue(null),
          create: jest.fn((dto: Partial<ExternalCommand>) => ({ ...dto })),
          save: jest.fn((entity: Partial<ExternalCommand>) =>
            Promise.resolve(entity),
          ),
        };
        const invitationRepo = {
          create: jest.fn((dto: Partial<UserInvitation>) => ({ ...dto })),
          save: jest.fn((entity: Partial<UserInvitation>) =>
            Promise.resolve(entity),
          ),
        };
        const manager = {
          getRepository: jest.fn((entityClass: unknown) => {
            if (entityClass === Tenant) return tenantRepo;
            if (entityClass === User) return userRepo;
            if (entityClass === UserInvitation) return invitationRepo;
            if (entityClass === PosSettings) return settingsRepo;
            if (entityClass === ExternalCommand) return commandRepo;
            throw new Error('Unknown entity');
          }),
        };
        const dataSource = {
          transaction: jest.fn((cb: (m: typeof manager) => Promise<unknown>) =>
            cb(manager),
          ),
        } as unknown as DataSource;
        const service = new WebhookService(
          dataSource,
          mockConfigService,
          mockAuditService,
        );
        return { service, userRepo, invitationRepo };
      };

      it('does not give the new owner the shared default password (nor initialPassword)', async () => {
        const { service, userRepo } = buildService(null);

        await service.process(basePayload('evt-owner-pw'), apiKey);

        const savedUser = userRepo.save.mock.calls[0][0];
        expect(typeof savedUser.passwordHash).toBe('string');
        await expect(
          bcrypt.compare('Password123!', savedUser.passwordHash as string),
        ).resolves.toBe(false);
        expect(savedUser.status).toBe('ACTIVE');
        expect(savedUser.isSuperAdmin).toBe(true);
      });

      it('saves a hashed invitation token expiring in 72h by default and returns the setup URL', async () => {
        const { service, invitationRepo } = buildService(null);
        const before = Date.now();

        const result = await service.process(
          basePayload('evt-owner-invite'),
          apiKey,
        );

        const after = Date.now();
        expect(invitationRepo.save).toHaveBeenCalledTimes(1);
        const invitation = invitationRepo.save.mock.calls[0][0];
        expect(invitation.userId).toBe('user-owner-42');
        expect(invitation.tokenHash).toMatch(/^[a-f0-9]{64}$/);

        const expiresAtMs = (invitation.expiresAt as Date).getTime();
        const ttl = 72 * 3600 * 1000;
        expect(expiresAtMs).toBeGreaterThanOrEqual(before + ttl);
        expect(expiresAtMs).toBeLessThanOrEqual(after + ttl);

        const data = (
          result as {
            data: { ownerSetupUrl: string | null; expiresAt: string | null };
          }
        ).data;
        const prefix = 'https://saji.example.com/auth/set-password?token=';
        expect(data.ownerSetupUrl?.startsWith(prefix)).toBe(true);
        expect(data.expiresAt).toBe(
          (invitation.expiresAt as Date).toISOString(),
        );

        const plainToken = (data.ownerSetupUrl as string).slice(prefix.length);
        expect(plainToken).toMatch(/^[a-f0-9]{64}$/);
        expect(invitation.tokenHash).not.toBe(plainToken);
        expect(
          crypto.createHash('sha256').update(plainToken).digest('hex'),
        ).toBe(invitation.tokenHash);
      });

      it('does not create an invitation when the owner user already exists', async () => {
        const { service, userRepo, invitationRepo } = buildService({
          id: 'existing-user',
          email: 'siti@saji.id',
        });

        const result = await service.process(
          basePayload('evt-owner-existing'),
          apiKey,
        );

        expect(userRepo.save).not.toHaveBeenCalled();
        expect(invitationRepo.save).not.toHaveBeenCalled();
        expect(result).toEqual({
          success: true,
          message: 'Event processed successfully',
          data: { ownerSetupUrl: null, expiresAt: null },
        });
      });
    });

    it('rejects tenant.created with invalid outletCount', async () => {
      const tenantRepo = {
        findOne: jest.fn().mockResolvedValue(null),
        create: jest.fn((dto: Partial<Tenant>) => ({ ...dto })),
        save: jest.fn((entity: Partial<Tenant>) => Promise.resolve(entity)),
      };
      const commandRepo = {
        findOne: jest.fn().mockResolvedValue(null),
      };
      const manager = {
        getRepository: jest.fn((entityClass: unknown) => {
          if (entityClass === Tenant) return tenantRepo;
          if (entityClass === ExternalCommand) return commandRepo;
          throw new Error('Unknown entity');
        }),
      };
      const dataSource = {
        transaction: jest.fn((cb: (m: typeof manager) => Promise<unknown>) =>
          cb(manager),
        ),
      } as unknown as DataSource;

      const service = new WebhookService(
        dataSource,
        mockConfigService,
        mockAuditService,
      );

      const payload: ConsoleWebhookDto = {
        event: 'tenant.created',
        eventId: 'evt-created-invalid',
        timestamp: new Date().toISOString(),
        data: {
          tenantId: 'tenant-new-2',
          businessName: 'Coffee Hub',
          ownerName: 'Budi',
          ownerEmail: 'budi@coffee.com',
          outletCount: 0,
          planType: 'PRO',
        },
      };

      await expect(service.process(payload, apiKey)).rejects.toThrow(
        BadRequestException,
      );
    });
  });

  describe('tenant.updated', () => {
    it('updates tenant profile fields and saves', async () => {
      const existingTenant: Partial<Tenant> = {
        id: 'tenant-1',
        businessName: 'Old Name',
        ownerName: 'Old Owner',
        ownerEmail: 'old@mail.com',
        ownerPhone: '123',
        planType: 'BASIC',
        status: TenantStatus.ACTIVE,
      };

      const tenantRepo = {
        findOne: jest.fn().mockResolvedValue(existingTenant),
        save: jest.fn((entity: Partial<Tenant>) => Promise.resolve(entity)),
      };
      const commandRepo = {
        findOne: jest.fn().mockResolvedValue(null),
        create: jest.fn((dto: Partial<ExternalCommand>) => ({ ...dto })),
        save: jest.fn((entity: Partial<ExternalCommand>) =>
          Promise.resolve(entity),
        ),
      };
      const manager = {
        getRepository: jest.fn((entityClass: unknown) => {
          if (entityClass === Tenant) return tenantRepo;
          if (entityClass === ExternalCommand) return commandRepo;
          throw new Error('Unknown entity');
        }),
      };
      const dataSource = {
        transaction: jest.fn((cb: (m: typeof manager) => Promise<unknown>) =>
          cb(manager),
        ),
      } as unknown as DataSource;

      const service = new WebhookService(
        dataSource,
        mockConfigService,
        mockAuditService,
      );

      const payload: ConsoleWebhookDto = {
        event: 'tenant.updated',
        eventId: 'evt-upd-1',
        timestamp: new Date().toISOString(),
        data: {
          tenantId: 'tenant-1',
          businessName: 'Updated Name',
          ownerName: 'Updated Owner',
          planType: 'ENTERPRISE',
          outletCount: 5,
        },
      };

      const result = await service.process(payload, apiKey);

      expect(result.success).toBe(true);
      expect(existingTenant.businessName).toBe('Updated Name');
      expect(existingTenant.ownerName).toBe('Updated Owner');
      expect(existingTenant.planType).toBe('ENTERPRISE');
      expect(existingTenant.maxOutlets).toBe(5);
      expect(tenantRepo.save).toHaveBeenCalledWith(existingTenant);
      expect(mockAuditRecord).toHaveBeenCalledWith(
        expect.objectContaining({ action: 'tenant.updated' }),
        manager,
      );
    });

    it('throws ForbiddenException when tenant is not found', async () => {
      const tenantRepo = {
        findOne: jest.fn().mockResolvedValue(null),
      };
      const commandRepo = {
        findOne: jest.fn().mockResolvedValue(null),
      };
      const manager = {
        getRepository: jest.fn((entityClass: unknown) => {
          if (entityClass === Tenant) return tenantRepo;
          if (entityClass === ExternalCommand) return commandRepo;
          throw new Error('Unknown entity');
        }),
      };
      const dataSource = {
        transaction: jest.fn((cb: (m: typeof manager) => Promise<unknown>) =>
          cb(manager),
        ),
      } as unknown as DataSource;

      const service = new WebhookService(
        dataSource,
        mockConfigService,
        mockAuditService,
      );

      const payload: ConsoleWebhookDto = {
        event: 'tenant.updated',
        eventId: 'evt-upd-missing',
        timestamp: new Date().toISOString(),
        data: { tenantId: 'non-existent' },
      };

      await expect(service.process(payload, apiKey)).rejects.toThrow(
        ForbiddenException,
      );
    });
  });

  describe('tenant.locked and tenant.unlocked', () => {
    it('locks tenant when tenant.locked is received', async () => {
      const existingTenant: Partial<Tenant> = {
        id: 'tenant-1',
        status: TenantStatus.ACTIVE,
      };

      const tenantRepo = {
        findOne: jest.fn().mockResolvedValue(existingTenant),
        save: jest.fn((entity: Partial<Tenant>) => Promise.resolve(entity)),
      };
      const commandRepo = {
        findOne: jest.fn().mockResolvedValue(null),
        create: jest.fn((dto: Partial<ExternalCommand>) => ({ ...dto })),
        save: jest.fn((entity: Partial<ExternalCommand>) =>
          Promise.resolve(entity),
        ),
      };
      const manager = {
        getRepository: jest.fn((entityClass: unknown) => {
          if (entityClass === Tenant) return tenantRepo;
          if (entityClass === ExternalCommand) return commandRepo;
          throw new Error('Unknown entity');
        }),
      };
      const dataSource = {
        transaction: jest.fn((cb: (m: typeof manager) => Promise<unknown>) =>
          cb(manager),
        ),
      } as unknown as DataSource;

      const service = new WebhookService(
        dataSource,
        mockConfigService,
        mockAuditService,
      );

      const payload: ConsoleWebhookDto = {
        event: 'tenant.locked',
        eventId: 'evt-lock-1',
        timestamp: new Date().toISOString(),
        data: { tenantId: 'tenant-1', reason: 'Subscription unpaid' },
      };

      const result = await service.process(payload, apiKey);

      expect(result.success).toBe(true);
      expect(existingTenant.status).toBe(TenantStatus.LOCKED);
      expect(tenantRepo.save).toHaveBeenCalledWith(existingTenant);
      expect(mockAuditRecord).toHaveBeenCalledWith(
        expect.objectContaining({
          action: 'tenant.locked',
          tenantId: 'tenant-1',
        }),
        manager,
      );
    });

    it('unlocks tenant when tenant.unlocked is received', async () => {
      const existingTenant: Partial<Tenant> = {
        id: 'tenant-1',
        status: TenantStatus.LOCKED,
      };

      const tenantRepo = {
        findOne: jest.fn().mockResolvedValue(existingTenant),
        save: jest.fn((entity: Partial<Tenant>) => Promise.resolve(entity)),
      };
      const commandRepo = {
        findOne: jest.fn().mockResolvedValue(null),
        create: jest.fn((dto: Partial<ExternalCommand>) => ({ ...dto })),
        save: jest.fn((entity: Partial<ExternalCommand>) =>
          Promise.resolve(entity),
        ),
      };
      const manager = {
        getRepository: jest.fn((entityClass: unknown) => {
          if (entityClass === Tenant) return tenantRepo;
          if (entityClass === ExternalCommand) return commandRepo;
          throw new Error('Unknown entity');
        }),
      };
      const dataSource = {
        transaction: jest.fn((cb: (m: typeof manager) => Promise<unknown>) =>
          cb(manager),
        ),
      } as unknown as DataSource;

      const service = new WebhookService(
        dataSource,
        mockConfigService,
        mockAuditService,
      );

      const payload: ConsoleWebhookDto = {
        event: 'tenant.unlocked',
        eventId: 'evt-unlock-1',
        timestamp: new Date().toISOString(),
        data: { tenantId: 'tenant-1' },
      };

      const result = await service.process(payload, apiKey);

      expect(result.success).toBe(true);
      expect(existingTenant.status).toBe(TenantStatus.ACTIVE);
      expect(tenantRepo.save).toHaveBeenCalledWith(existingTenant);
      expect(mockAuditRecord).toHaveBeenCalledWith(
        expect.objectContaining({
          action: 'tenant.unlocked',
          tenantId: 'tenant-1',
        }),
        manager,
      );
    });
  });

  describe('tenant.deleted', () => {
    it('sets tenant status to LOCKED to preserve historical data while blocking operations', async () => {
      const existingTenant: Partial<Tenant> = {
        id: 'tenant-to-delete',
        status: TenantStatus.ACTIVE,
      };

      const tenantRepo = {
        findOne: jest.fn().mockResolvedValue(existingTenant),
        save: jest.fn((entity: Partial<Tenant>) => Promise.resolve(entity)),
      };
      const commandRepo = {
        findOne: jest.fn().mockResolvedValue(null),
        create: jest.fn((dto: Partial<ExternalCommand>) => ({ ...dto })),
        save: jest.fn((entity: Partial<ExternalCommand>) =>
          Promise.resolve(entity),
        ),
      };
      const manager = {
        getRepository: jest.fn((entityClass: unknown) => {
          if (entityClass === Tenant) return tenantRepo;
          if (entityClass === ExternalCommand) return commandRepo;
          throw new Error('Unknown entity');
        }),
      };
      const dataSource = {
        transaction: jest.fn((cb: (m: typeof manager) => Promise<unknown>) =>
          cb(manager),
        ),
      } as unknown as DataSource;

      const service = new WebhookService(
        dataSource,
        mockConfigService,
        mockAuditService,
      );

      const payload: ConsoleWebhookDto = {
        event: 'tenant.deleted',
        eventId: 'evt-del-1',
        timestamp: new Date().toISOString(),
        data: { tenantId: 'tenant-to-delete' },
      };

      const result = await service.process(payload, apiKey);

      expect(result.success).toBe(true);
      expect(existingTenant.status).toBe(TenantStatus.LOCKED);
      expect(tenantRepo.save).toHaveBeenCalledWith(existingTenant);
      expect(mockAuditRecord).toHaveBeenCalledWith(
        expect.objectContaining({
          action: 'tenant.deleted',
          tenantId: 'tenant-to-delete',
        }),
        manager,
      );
    });
  });

  describe('tenant.owner_setup.resend', () => {
    const tenant: Partial<Tenant> = {
      id: 'tenant-1',
      ownerEmail: 'owner@coffee.com',
      status: TenantStatus.ACTIVE,
    };

    function setup(options: {
      tenant?: Partial<Tenant> | null;
      ownerByEmail?: Partial<User> | null;
      ownerFallback?: Partial<User> | null;
      proofCount?: number;
    }) {
      const tenantRepo = {
        findOne: jest
          .fn()
          .mockResolvedValue(
            options.tenant === undefined ? { ...tenant } : options.tenant,
          ),
        save: jest.fn(),
      };
      const userRepo = {
        findOne: jest
          .fn()
          .mockResolvedValueOnce(
            options.ownerByEmail === undefined
              ? { id: 'owner-1', email: 'owner@coffee.com' }
              : options.ownerByEmail,
          )
          .mockResolvedValueOnce(options.ownerFallback ?? null),
      };
      const auditRepo = {
        count: jest.fn().mockResolvedValue(options.proofCount ?? 0),
      };
      const invitationRepo = {
        update: jest.fn().mockResolvedValue({ affected: 1 }),
        create: jest.fn((dto: Partial<UserInvitation>) => ({ ...dto })),
        save: jest.fn((entity: Partial<UserInvitation>) =>
          Promise.resolve(entity),
        ),
      };
      const commandRepo = {
        findOne: jest.fn().mockResolvedValue(null),
        create: jest.fn((dto: Partial<ExternalCommand>) => ({ ...dto })),
        save: jest.fn((entity: Partial<ExternalCommand>) =>
          Promise.resolve(entity),
        ),
      };
      const manager = {
        getRepository: jest.fn((entityClass: unknown) => {
          if (entityClass === Tenant) return tenantRepo;
          if (entityClass === User) return userRepo;
          if (entityClass === AuditLog) return auditRepo;
          if (entityClass === UserInvitation) return invitationRepo;
          if (entityClass === ExternalCommand) return commandRepo;
          throw new Error('Unknown entity');
        }),
      };
      const dataSource = {
        transaction: jest.fn((cb: (m: typeof manager) => Promise<unknown>) =>
          cb(manager),
        ),
      } as unknown as DataSource;
      const service = new WebhookService(
        dataSource,
        mockConfigService,
        mockAuditService,
      );
      return {
        service,
        tenantRepo,
        userRepo,
        auditRepo,
        invitationRepo,
        commandRepo,
      };
    }

    const payload: ConsoleWebhookDto = {
      event: 'tenant.owner_setup.resend',
      eventId: 'evt-resend-1',
      timestamp: new Date().toISOString(),
      data: { tenantId: 'tenant-1' },
    };

    it('invalidates unused owner links and returns a fresh 72h setup URL', async () => {
      const ctx = setup({});
      const before = Date.now();

      const result = await ctx.service.process(payload, apiKey);

      expect(result).toEqual({
        success: true,
        message: 'Event processed successfully',
        data: {
          ownerSetupUrl: expect.stringContaining(
            'https://saji.example.com/auth/set-password?token=',
          ) as unknown,
          expiresAt: expect.any(String) as unknown,
        },
      });
      expect(ctx.userRepo.findOne).toHaveBeenCalledWith({
        where: { tenantId: 'tenant-1', email: 'owner@coffee.com' },
      });
      expect(ctx.invitationRepo.update).toHaveBeenCalledWith(
        { userId: 'owner-1', usedAt: expect.anything() as unknown },
        { usedAt: expect.any(Date) as unknown },
      );
      expect(ctx.invitationRepo.save).toHaveBeenCalledWith(
        expect.objectContaining({ userId: 'owner-1' }),
      );
      const saved = ctx.invitationRepo.save.mock.calls[0][0] as UserInvitation;
      const hours = (saved.expiresAt.getTime() - before) / 3600_000;
      expect(hours).toBeGreaterThan(71.9);
      expect(hours).toBeLessThan(72.1);
      expect(ctx.commandRepo.save).toHaveBeenCalledWith(
        expect.objectContaining({
          eventId: 'evt-resend-1',
          eventName: 'tenant.owner_setup.resend',
        }),
      );
      expect(mockAuditRecord).toHaveBeenCalledWith(
        expect.objectContaining({
          action: 'tenant.owner_setup.resend',
          tenantId: 'tenant-1',
        }),
        expect.anything(),
      );
      // The tenant row itself is not modified by a resend.
      expect(ctx.tenantRepo.save).not.toHaveBeenCalled();
    });

    it('falls back to the oldest super admin when ownerEmail no longer matches', async () => {
      const ctx = setup({
        ownerByEmail: null,
        ownerFallback: { id: 'owner-2', email: 'old@coffee.com' },
      });

      const result = await ctx.service.process(payload, apiKey);

      expect(result.success).toBe(true);
      expect(ctx.userRepo.findOne).toHaveBeenLastCalledWith({
        where: { tenantId: 'tenant-1', isSuperAdmin: true },
        order: { createdAt: 'ASC' },
      });
      expect(ctx.invitationRepo.save).toHaveBeenCalledWith(
        expect.objectContaining({ userId: 'owner-2' }),
      );
    });

    it('rejects with 409 OWNER_PASSWORD_ALREADY_SET when the owner already set a password', async () => {
      const ctx = setup({ proofCount: 1 });

      const error = await ctx.service
        .process(payload, apiKey)
        .catch((e: unknown) => e);

      expect(error).toBeInstanceOf(ConflictException);
      expect((error as ConflictException).getResponse()).toEqual(
        expect.objectContaining({ code: 'OWNER_PASSWORD_ALREADY_SET' }),
      );
      expect(ctx.invitationRepo.update).not.toHaveBeenCalled();
      expect(ctx.invitationRepo.save).not.toHaveBeenCalled();
      expect(ctx.commandRepo.save).not.toHaveBeenCalled();
    });

    it('rejects with 404 OWNER_NOT_FOUND when the tenant has no owner user', async () => {
      const ctx = setup({ ownerByEmail: null, ownerFallback: null });

      const error = await ctx.service
        .process(payload, apiKey)
        .catch((e: unknown) => e);

      expect(error).toBeInstanceOf(NotFoundException);
      expect((error as NotFoundException).getResponse()).toEqual(
        expect.objectContaining({ code: 'OWNER_NOT_FOUND' }),
      );
      expect(ctx.invitationRepo.save).not.toHaveBeenCalled();
    });

    it('throws ForbiddenException when the tenant is unknown', async () => {
      const ctx = setup({ tenant: null });

      await expect(ctx.service.process(payload, apiKey)).rejects.toThrow(
        ForbiddenException,
      );
      expect(ctx.userRepo.findOne).not.toHaveBeenCalled();
    });
  });
});
