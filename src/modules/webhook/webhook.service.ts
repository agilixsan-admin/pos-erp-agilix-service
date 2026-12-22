import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
  UnauthorizedException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { DataSource, EntityManager, In, IsNull, Repository } from 'typeorm';
import { ConsoleWebhookDto } from './console-webhook.dto';
import { ExternalCommand } from './external-command.entity';
import { Tenant } from '../tenant/tenant.entity';
import { PosSettings } from '../settings/entities/pos-settings.entity';
import { AuditService } from '../audit/audit.service';
import { TenantStatus } from '../tenant/tenant-status.enum';
import { User } from '../user/user.entity';
import { UserInvitation } from '../user/entities/user-invitation.entity';
import { AuditLog } from '../audit/audit-log.entity';
import {
  buildSetPasswordUrl,
  generateInvitationToken,
} from '../user/invitation-token.util';
import * as bcrypt from 'bcryptjs';
import * as crypto from 'crypto';

export interface TenantCreatedResult {
  ownerSetupUrl: string | null;
  expiresAt: string | null;
}

export const OWNER_SETUP_RESEND_EVENT = 'tenant.owner_setup.resend';

const supportedEvents = new Set([
  'tenant.created',
  'tenant.updated',
  'tenant.locked',
  'tenant.unlocked',
  'tenant.deleted',
  OWNER_SETUP_RESEND_EVENT,
]);

/**
 * Audit actions that prove the owner already knows a password they chose
 * themselves (redeemed a setup link, or logged in successfully).
 */
const OWNER_PASSWORD_PROOF_ACTIONS = ['USER_PASSWORD_SET', 'USER_LOGIN'];

@Injectable()
export class WebhookService {
  constructor(
    private readonly dataSource: DataSource,
    private readonly config: ConfigService,
    private readonly audit: AuditService,
  ) {}

  async process(payload: ConsoleWebhookDto, apiKey: string | undefined) {
    this.verifyApiKey(apiKey);
    if (!supportedEvents.has(payload.event)) {
      throw new BadRequestException({
        success: false,
        message: 'Unsupported event',
        code: 'UNSUPPORTED_EVENT',
      });
    }
    const tenantId = this.getTenantId(payload);
    return this.dataSource.transaction(async (manager) => {
      const commandRepository = manager.getRepository(ExternalCommand);
      const existing = await commandRepository.findOne({
        where: { eventId: payload.eventId },
      });
      if (existing)
        return { success: true, message: 'Event already processed' };

      const tenantRepository = manager.getRepository(Tenant);
      let tenant = await tenantRepository.findOne({ where: { id: tenantId } });
      let ownerSetup: TenantCreatedResult = {
        ownerSetupUrl: null,
        expiresAt: null,
      };
      if (payload.event === 'tenant.created') {
        if (!tenant) {
          const outletCount = Number(payload.data.outletCount ?? 1);
          if (!Number.isInteger(outletCount) || outletCount < 1) {
            throw new BadRequestException({
              success: false,
              message: 'Invalid outlet count',
              code: 'INVALID_PAYLOAD',
            });
          }

          tenant = tenantRepository.create({
            id: tenantId,
            businessName: this.requiredString(
              payload.data.businessName,
              'businessName',
            ),
            ownerName: this.requiredString(payload.data.ownerName, 'ownerName'),
            ownerEmail: this.requiredString(
              payload.data.ownerEmail,
              'ownerEmail',
            ),
            ownerPhone: this.optionalString(payload.data.ownerPhone),
            planType: this.requiredString(payload.data.planType, 'planType'),
            maxOutlets: outletCount,
            expiryDate: this.parseDate(payload.data.expiryDate),
            status: TenantStatus.ACTIVE,
          });
          await tenantRepository.save(tenant);

          // Provision Default Owner User for POS Login
          const userRepository = manager.getRepository(User);
          const existingUser = await userRepository.findOne({
            where: { email: tenant.ownerEmail },
          });
          if (!existingUser) {
            // Owner gets an unusable random password; they set their own
            // password through the one-time setup link (same as staff invites).
            const rawPassword = crypto.randomBytes(24).toString('hex');
            const saltRounds = Number(process.env.BCRYPT_SALT_ROUNDS ?? 12);
            const passwordHash = await bcrypt.hash(rawPassword, saltRounds);

            const savedOwner = await userRepository.save(
              userRepository.create({
                tenantId,
                outletId: null,
                roleId: null,
                name: tenant.ownerName,
                email: tenant.ownerEmail,
                passwordHash,
                isSuperAdmin: true,
                status: 'ACTIVE',
              }),
            );

            ownerSetup = await this.createOwnerInvitation(
              manager.getRepository(UserInvitation),
              savedOwner.id,
            );
          }

          const settingsRepository = manager.getRepository(PosSettings);
          const existingSettings = await settingsRepository.findOne({
            where: { tenantId, outletId: IsNull() },
          });
          if (!existingSettings) {
            await settingsRepository.save(
              settingsRepository.create({
                tenantId,
                outletId: null,
                taxEnabled: false,
                taxRate: 0,
                taxName: 'Tax',
                discountEnabled: false,
                discountType: 'PERCENTAGE',
                discountValue: 0,
                cashEnabled: true,
                qrisEnabled: true,
              }),
            );
          }
        }
      } else if (payload.event === OWNER_SETUP_RESEND_EVENT) {
        if (!tenant)
          throw new ForbiddenException({
            success: false,
            message: 'Tenant not found',
            code: 'TENANT_NOT_FOUND',
          });
        ownerSetup = await this.resendOwnerInvitation(manager, tenant);
      } else {
        if (!tenant)
          throw new ForbiddenException({
            success: false,
            message: 'Tenant not found',
            code: 'TENANT_NOT_FOUND',
          });
        if (
          payload.event === 'tenant.locked' ||
          payload.event === 'tenant.deleted'
        )
          tenant.status = TenantStatus.LOCKED;
        if (payload.event === 'tenant.unlocked')
          tenant.status = TenantStatus.ACTIVE;
        if (payload.event === 'tenant.updated') {
          tenant.businessName =
            this.optionalString(payload.data.businessName) ??
            tenant.businessName;
          tenant.ownerName =
            this.optionalString(payload.data.ownerName) ?? tenant.ownerName;
          tenant.ownerEmail =
            this.optionalString(payload.data.ownerEmail) ?? tenant.ownerEmail;
          tenant.ownerPhone =
            this.optionalString(payload.data.ownerPhone) ?? tenant.ownerPhone;
          tenant.planType =
            this.optionalString(payload.data.planType) ?? tenant.planType;
          if (payload.data.outletCount !== undefined) {
            const oc = Number(payload.data.outletCount);
            if (Number.isInteger(oc) && oc >= 1) {
              tenant.maxOutlets = oc;
            }
          }
          if (payload.data.expiryDate)
            tenant.expiryDate = this.parseDate(payload.data.expiryDate);
        }
        await tenantRepository.save(tenant);
      }

      await commandRepository.save(
        commandRepository.create({
          eventId: payload.eventId,
          eventName: payload.event,
          tenantId,
          payload: payload as unknown as Record<string, unknown>,
          status: 'PROCESSED',
          processedAt: new Date(),
        }),
      );

      await this.audit.record(
        {
          action: payload.event,
          tenantId,
          actorType: 'CONSOLE',
          metadata: { eventId: payload.eventId },
        },
        manager,
      );

      if (
        payload.event === 'tenant.created' ||
        payload.event === OWNER_SETUP_RESEND_EVENT
      ) {
        return {
          success: true,
          message: 'Event processed successfully',
          data: ownerSetup,
        };
      }
      return { success: true, message: 'Event processed successfully' };
    });
  }

  /**
   * Issue a fresh owner setup link (tenant.owner_setup.resend).
   * Refuses when the owner has already chosen a password, so a resend can
   * never be used to take over an account that is in use.
   */
  private async resendOwnerInvitation(
    manager: EntityManager,
    tenant: Tenant,
  ): Promise<TenantCreatedResult> {
    const userRepository = manager.getRepository(User);
    const owner =
      (await userRepository.findOne({
        where: { tenantId: tenant.id, email: tenant.ownerEmail },
      })) ??
      (await userRepository.findOne({
        where: { tenantId: tenant.id, isSuperAdmin: true },
        order: { createdAt: 'ASC' },
      }));
    if (!owner)
      throw new NotFoundException({
        success: false,
        message: 'Owner user not found',
        code: 'OWNER_NOT_FOUND',
      });

    const passwordProof = await manager.getRepository(AuditLog).count({
      where: {
        tenantId: tenant.id,
        actorId: owner.id,
        action: In(OWNER_PASSWORD_PROOF_ACTIONS),
      },
    });
    if (passwordProof > 0)
      throw new ConflictException({
        success: false,
        message: 'Owner already set password',
        code: 'OWNER_PASSWORD_ALREADY_SET',
      });

    const invitationRepository = manager.getRepository(UserInvitation);
    // Invalidate earlier unused links (same approach as staff invitations).
    await invitationRepository.update(
      { userId: owner.id, usedAt: IsNull() },
      { usedAt: new Date() },
    );
    return this.createOwnerInvitation(invitationRepository, owner.id);
  }

  private async createOwnerInvitation(
    invitationRepository: Repository<UserInvitation>,
    userId: string,
  ): Promise<TenantCreatedResult> {
    const { plainToken, tokenHash } = generateInvitationToken();
    const expiryHours = Number(
      this.config.get<number>('app.ownerInvitationExpiresHours') ?? 72,
    );
    const expiresAt = new Date(Date.now() + expiryHours * 3600 * 1000);

    await invitationRepository.save(
      invitationRepository.create({ userId, tokenHash, expiresAt }),
    );

    const frontendUrl =
      this.config.get<string>('app.frontendUrl') ?? 'http://localhost:3000';
    return {
      ownerSetupUrl: buildSetPasswordUrl(frontendUrl, plainToken),
      expiresAt: expiresAt.toISOString(),
    };
  }

  private verifyApiKey(apiKey: string | undefined) {
    const expected = this.config.get<string>('console.apiKey');
    if (!apiKey || !expected || apiKey !== expected) {
      throw new UnauthorizedException({
        success: false,
        message: 'Invalid API key',
        code: 'INVALID_API_KEY',
      });
    }
  }

  private getTenantId(payload: ConsoleWebhookDto) {
    const value = payload.data.tenantId;
    if (typeof value !== 'string' || !value)
      throw new BadRequestException({
        success: false,
        message: 'Tenant ID is required',
        code: 'INVALID_PAYLOAD',
      });
    return value;
  }

  private requiredString(value: unknown, field: string) {
    const result = this.optionalString(value);
    if (!result)
      throw new BadRequestException({
        success: false,
        message: `${field} is required`,
        code: 'INVALID_PAYLOAD',
      });
    return result;
  }

  private optionalString(value: unknown) {
    return typeof value === 'string' && value.trim() ? value.trim() : undefined;
  }

  private parseDate(value: unknown) {
    if (typeof value !== 'string') return null;
    const date = new Date(value);
    return Number.isNaN(date.getTime()) ? null : date;
  }
}
