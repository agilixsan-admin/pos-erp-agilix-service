import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { EntityManager, In, Repository } from 'typeorm';
import { User } from '../user/user.entity';
import { AuditLog } from './audit-log.entity';
import { QueryAuditLogDto } from './dto/query-audit-log.dto';

export interface AuditRecordOptions {
  action: string;
  tenantId: string | null;
  actorType: string;
  actorId?: string | null;
  metadata?: Record<string, unknown>;
}

/** Audit log row with the acting user's display details, when the actor is a user. */
export type AuditLogWithActor = AuditLog & {
  actorName: string | null;
  actorEmail: string | null;
};

export interface PaginatedAuditLogs {
  data: AuditLogWithActor[];
  meta: {
    page: number;
    limit: number;
    total: number;
    totalPages: number;
  };
}

@Injectable()
export class AuditService {
  constructor(
    @InjectRepository(AuditLog)
    private readonly logs: Repository<AuditLog>,
    @InjectRepository(User)
    private readonly users: Repository<User>,
  ) {}

  /**
   * Record an audit log entry.
   * Pass an EntityManager when calling from within an existing transaction
   * to ensure the audit record participates in the same transaction.
   */
  record(
    options: AuditRecordOptions,
    manager?: EntityManager,
  ): Promise<AuditLog> {
    const repo = manager ? manager.getRepository(AuditLog) : this.logs;
    return repo.save(
      repo.create({
        action: options.action,
        tenantId: options.tenantId,
        actorType: options.actorType,
        actorId: options.actorId ?? null,
        metadata: options.metadata ?? {},
      }),
    );
  }

  /**
   * Retrieve paginated audit logs scoped to a tenant.
   */
  async findAll(
    tenantId: string,
    query: QueryAuditLogDto,
  ): Promise<PaginatedAuditLogs> {
    const {
      page = 1,
      limit = 20,
      action,
      actorType,
      actorId,
      startDate,
      endDate,
    } = query;

    const qb = this.logs
      .createQueryBuilder('log')
      .where('log.tenantId = :tenantId', { tenantId })
      .orderBy('log.createdAt', 'DESC')
      .skip((page - 1) * limit)
      .take(limit);

    if (action) {
      qb.andWhere('log.action = :action', { action });
    }

    if (actorType) {
      qb.andWhere('log.actorType = :actorType', { actorType });
    }

    if (actorId) {
      qb.andWhere('log.actorId = :actorId', { actorId });
    }

    if (startDate) {
      qb.andWhere('log.createdAt >= :startDate', { startDate });
    }

    if (endDate) {
      qb.andWhere('log.createdAt <= :endDate', { endDate });
    }

    const [logs, total] = await qb.getManyAndCount();
    const data = await this.attachActors(tenantId, logs);

    return {
      data,
      meta: {
        page,
        limit,
        total,
        totalPages: Math.ceil(total / limit),
      },
    };
  }

  /**
   * Resolve actor names in one query. actor_id has no foreign key, so a user
   * that was deleted since the event simply resolves to null.
   */
  private async attachActors(
    tenantId: string,
    logs: AuditLog[],
  ): Promise<AuditLogWithActor[]> {
    const userIds = [
      ...new Set(
        logs
          .filter((log) => log.actorType === 'USER' && log.actorId)
          .map((log) => log.actorId as string),
      ),
    ];
    const users = userIds.length
      ? await this.users.find({
          select: { id: true, name: true, email: true },
          where: { id: In(userIds), tenantId },
        })
      : [];
    const byId = new Map(users.map((u) => [u.id, u]));

    return logs.map((log) => {
      const actor =
        log.actorType === 'USER' && log.actorId ? byId.get(log.actorId) : null;
      return Object.assign(log, {
        actorName: actor?.name ?? null,
        actorEmail: actor?.email ?? null,
      });
    });
  }
}
