// services/iam-service/src/schemas/repositories/role.repository.ts

import BaseRepository from '@plantilla/shared/repositories/base.repository';
import db from '#schemas';
import type defineRole from '#schemas/models/role.model';

class RoleRepository extends BaseRepository<defineRole.Instance> {
  constructor() {
    super(db.models.Role);
  }

  findActiveByCode(code: string): Promise<defineRole.Instance | null> {
    return this._findOne({ code, is_active: true });
  }

  findAllActive(): Promise<defineRole.Instance[]> {
    return this._findAll({ is_active: true }, { order: [['code', 'ASC']] });
  }
}

const roleRepository = new RoleRepository();

export = roleRepository;
