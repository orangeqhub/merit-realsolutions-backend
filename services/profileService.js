'use strict';

const path = require('path');
const fs = require('fs');
const { Op } = require('sequelize');
const { User } = require('../models');
const { ROLE_LABELS, ROLES } = require('../constants/hierarchy');
const userService = require('./userService');
const auditLogService = require('./auditLogService');

const PROFILE_ATTRIBUTES = [
  'id', 'name', 'email', 'mobile', 'alternateMobile', 'username', 'employeeCode',
  'role', 'status', 'managerId', 'createdBy', 'areaId', 'profilePhoto',
  'address', 'houseNumber', 'street', 'locality', 'city', 'district', 'state', 'country', 'pincode',
  'gender', 'dateOfBirth', 'occupation', 'bio', 'emergencyContact',
  'aadhaarNumber', 'panNumber', 'agencyName', 'gstNumber', 'reraNumber',
  'bankAccountNumber', 'bankIfsc', 'bankName', 'bankAccountHolder',
  'mustChangePassword', 'isFirstLogin', 'passwordChangedAt', 'lastLoginAt',
  'createdAt', 'updatedAt', 'createdByRole',
];

const EDITABLE_FIELDS = [
  'name', 'email', 'mobile', 'alternateMobile', 'gender', 'dateOfBirth', 'occupation',
  'address', 'houseNumber', 'street', 'locality', 'city', 'district', 'state', 'country', 'pincode',
  'emergencyContact', 'bio',
  'aadhaarNumber', 'panNumber', 'agencyName', 'gstNumber', 'reraNumber',
  'bankAccountNumber', 'bankIfsc', 'bankName', 'bankAccountHolder',
];

const CREATOR_INCLUDE = {
  model: User,
  as: 'creator',
  attributes: ['id', 'name', 'employeeCode', 'role', 'username'],
};

const MANAGER_INCLUDE = {
  model: User,
  as: 'manager',
  attributes: ['id', 'name', 'employeeCode', 'role', 'username'],
};

class ProfileService {
  displayId(user) {
    if (user.employeeCode) return user.employeeCode;
    if (user.role === ROLES.CUSTOMER) return `CUS-${String(user.id).padStart(6, '0')}`;
    return String(user.id);
  }

  formatProfile(user, activity = []) {
    const plain = user.get ? user.get({ plain: true }) : user;
    delete plain.password;

    return {
      ...plain,
      roleLabel: ROLE_LABELS[plain.role] || plain.role,
      displayId: this.displayId(plain),
      memberSince: plain.createdAt,
      createdByName: plain.creator?.name || null,
      managerName: plain.manager?.name || null,
      assignedArea: plain.areaId ? `Area #${plain.areaId}` : null,
      accountStatus: plain.status,
      twoFactorEnabled: false,
      readOnlyFields: [
        'username',
        'displayId',
        'employeeCode',
        'role',
        'roleLabel',
        'status',
        'createdAt',
        'createdBy',
        'createdByName',
        'areaId',
        'assignedArea',
        'managerId',
      ],
      activity,
    };
  }

  async getProfile(userId) {
    const user = await User.findByPk(userId, {
      attributes: PROFILE_ATTRIBUTES,
      include: [CREATOR_INCLUDE, MANAGER_INCLUDE],
    });
    if (!user) throw new Error('USER_NOT_FOUND');

    const activity = await auditLogService.listForUser(userId, 10);
    return this.formatProfile(user, activity);
  }

  buildChanges(before, after) {
    const changes = {};
    EDITABLE_FIELDS.forEach((field) => {
      const prev = before[field] ?? null;
      const next = after[field] ?? null;
      if (String(prev) !== String(next)) {
        changes[field] = { from: prev, to: next };
      }
    });
    return changes;
  }

  async updateProfile(userId, payload, meta = {}) {
    const user = await User.findByPk(userId);
    if (!user) throw new Error('USER_NOT_FOUND');

    if (!payload.name || !String(payload.name).trim()) {
      throw new Error('NAME_REQUIRED');
    }

    const updates = {};
    EDITABLE_FIELDS.forEach((field) => {
      if (payload[field] !== undefined) {
        updates[field] = payload[field] === '' ? null : payload[field];
      }
    });

    if (updates.mobile) {
      updates.mobile = await userService.assertMobileAvailable(updates.mobile, userId);
    }
    if (updates.alternateMobile) {
      updates.alternateMobile = userService.normalizeMobile(updates.alternateMobile);
    }
    if (updates.email) {
      const existing = await User.findOne({
        where: { email: updates.email, id: { [Op.ne]: userId } },
      });
      if (existing) throw new Error('EMAIL_ALREADY_EXISTS');
    }

    const before = user.get({ plain: true });
    await user.update(updates);
    await user.reload({ include: [CREATOR_INCLUDE, MANAGER_INCLUDE] });

    const changes = this.buildChanges(before, user.get({ plain: true }));
    if (Object.keys(changes).length) {
      await auditLogService.log({
        userId,
        actorId: userId,
        action: 'PROFILE_UPDATED',
        changes,
        ipAddress: meta.ipAddress,
        userAgent: meta.userAgent,
      });
    }

    return this.getProfile(userId);
  }

  resolveStoredPhotoPath(profilePhoto) {
    if (!profilePhoto) return null;
    if (profilePhoto.startsWith('http://') || profilePhoto.startsWith('https://')) return null;
    const relative = profilePhoto.startsWith('/') ? profilePhoto.slice(1) : profilePhoto;
    return path.resolve(__dirname, '..', relative);
  }

  async uploadPhoto(userId, file, meta = {}) {
    if (!file) throw new Error('PROFILE_PHOTO_REQUIRED');

    const user = await User.findByPk(userId);
    if (!user) throw new Error('USER_NOT_FOUND');

    const oldPath = this.resolveStoredPhotoPath(user.profilePhoto);
    const storedPath = `/uploads/users/${file.filename}`;

    const previous = user.profilePhoto;
    await user.update({ profilePhoto: storedPath });

    if (oldPath && fs.existsSync(oldPath)) {
      fs.unlinkSync(oldPath);
    }

    await auditLogService.log({
      userId,
      actorId: userId,
      action: 'PROFILE_PHOTO_UPDATED',
      changes: { profilePhoto: { from: previous, to: storedPath } },
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
    });

    return this.getProfile(userId);
  }

  async deletePhoto(userId, meta = {}) {
    const user = await User.findByPk(userId);
    if (!user) throw new Error('USER_NOT_FOUND');

    const oldPath = this.resolveStoredPhotoPath(user.profilePhoto);
    const previous = user.profilePhoto;
    await user.update({ profilePhoto: null });

    if (oldPath && fs.existsSync(oldPath)) {
      fs.unlinkSync(oldPath);
    }

    await auditLogService.log({
      userId,
      actorId: userId,
      action: 'PROFILE_PHOTO_REMOVED',
      changes: { profilePhoto: { from: previous, to: null } },
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
    });

    return this.getProfile(userId);
  }
}

module.exports = new ProfileService();
