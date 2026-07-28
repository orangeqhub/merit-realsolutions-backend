'use strict';

const { Op } = require('sequelize');
const { sequelize, User, PartnerMeeting, Property, PropertyEnquiry, SiteVisitRequest } = require('../models');
const propertyEnquiryRepository = require('../repositories/propertyEnquiryRepository');
const propertyRepository = require('../repositories/propertyRepository');
const entityAssignmentService = require('./entityAssignmentService');
const salesAssignmentService = require('./salesAssignmentService');
const appNotificationService = require('./appNotificationService');
const userService = require('./userService');
const { ROLES } = require('../constants/hierarchy');
const { parsePagination, buildPaginationMeta, parseSort } = require('../utils/customerPortalQuery');
const {
  mapEnquiryDisplayStatus,
  mapVisitDisplayStatus,
  enquiryDbStatusesForFilter,
  visitDbStatusesForFilter,
  enquiryPermissions,
  visitPermissions,
  buildEnquiryTimeline,
  buildVisitTimeline,
} = require('../utils/customerPortalStatus');

class PropertyEnquiryService {
  toResponse(record) {
    const plain = record.get ? record.get({ plain: true }) : record;
    return {
      id: plain.id,
      uuid: plain.uuid,
      name: plain.name,
      mobile: plain.mobile,
      email: plain.email,
      city: plain.city,
      message: plain.message,
      purpose: plain.purpose,
      needSiteVisit: plain.needSiteVisit,
      preferredSiteVisitDate: plain.preferredSiteVisitDate,
      preferredTime: plain.preferredTime,
      vehiclePreference: plain.vehiclePreference || 'COMPANY',
      pickupAddress: plain.pickupAddress || null,
      pickupLandmark: plain.pickupLandmark || null,
      expectedArrivalTime: plain.expectedArrivalTime || null,
      additionalNotes: plain.additionalNotes,
      assignmentSource: plain.assignmentSource,
      status: plain.status,
      propertyId: plain.propertyId,
      assigneeUserId: plain.assigneeUserId,
      customerUserId: plain.customerUserId,
      createdAt: plain.createdAt,
      updatedAt: plain.updatedAt,
      property: plain.property
        ? {
            id: plain.property.id,
            uuid: plain.property.uuid,
            propertyTitle: plain.property.propertyTitle,
            propertyCode: plain.property.propertyCode,
            city: plain.property.city,
          }
        : null,
      assignee: entityAssignmentService.toAssigneeCard(plain.assignee),
    };
  }

  async getManagerChain(userId) {
    const chain = [];
    let current = userId ? await User.findByPk(userId) : null;
    const seen = new Set();

    while (current?.managerId && !seen.has(current.managerId)) {
      seen.add(current.managerId);
      const manager = await User.findByPk(current.managerId);
      if (!manager) break;
      if ([ROLES.AREA_BUSINESS_COORDINATOR, ROLES.AREA_BUSINESS_PARTNER, ROLES.ADMIN].includes(manager.role)) {
        chain.push(manager);
      }
      current = manager;
    }

    return chain;
  }

  async notifyEnquiryStakeholders({ enquiry, property, assigneeUserId, siteVisitCreated = false, siteVisit = null }) {
    const propertyTitle = property.propertyTitle || 'Property';
    const customerLabel = enquiry.name;
    const meetingId = siteVisit?.id || null;
    let siteVisitRequestId = null;
    if (meetingId) {
      const siteVisitWorkflowService = require('./siteVisitWorkflowService');
      const request = await siteVisitWorkflowService.ensureFromMeetingId(meetingId);
      siteVisitRequestId = request?.id || null;
    }
    const basePayload = {
      eventType: siteVisitCreated ? 'SITE_VISIT_REQUESTED' : 'ENQUIRY_SUBMITTED',
      title: siteVisitCreated ? 'New Site Visit Request' : 'New Property Enquiry',
      message: siteVisitCreated
        ? `${customerLabel} requested a site visit for ${propertyTitle}.`
        : `${customerLabel} submitted an enquiry for ${propertyTitle}.`,
      level: 'INFO',
      priority: 'HIGH',
      entityType: siteVisitCreated ? 'MEETING' : 'PROPERTY_ENQUIRY',
      entityId: siteVisitCreated ? meetingId : enquiry.id,
      metadata: {
        enquiryId: enquiry.id,
        propertyId: property.id,
        propertyUuid: property.uuid,
        meetingId,
        siteVisitRequestId,
        siteVisitId: siteVisitRequestId,
        actionType: siteVisitCreated ? 'OPEN_SITE_VISIT' : 'OPEN_ENQUIRY',
      },
    };

    await appNotificationService.notifyAdmins(basePayload);

    if (!assigneeUserId) return;

    const assignee = await User.findByPk(assigneeUserId);
    if (assignee) {
      await appNotificationService.notify({
        ...basePayload,
        recipientUserId: assignee.id,
        recipientRole: assignee.role,
      });
    }

    const managers = await this.getManagerChain(assigneeUserId);
    for (const manager of managers) {
      if (manager.role === ROLES.ADMIN) continue;
      // eslint-disable-next-line no-await-in-loop
      await appNotificationService.notify({
        ...basePayload,
        recipientUserId: manager.id,
        recipientRole: manager.role,
        priority: 'MEDIUM',
      });
    }
  }

  async createSiteVisitFromEnquiry(enquiry, property, assigneeUserId, transaction) {
    if (!enquiry.needSiteVisit || !enquiry.preferredSiteVisitDate) return null;

    const meeting = await PartnerMeeting.create({
      title: `Site Visit — ${enquiry.name}`,
      meetingType: 'SITE_VISIT',
      meetingDate: enquiry.preferredSiteVisitDate,
      meetingTime: enquiry.preferredTime || '10:00',
      location: [property.locality, property.city, property.state].filter(Boolean).join(', ') || 'To be confirmed',
      remarks: [enquiry.message, enquiry.additionalNotes].filter(Boolean).join('\n') || null,
      propertyId: property.id,
      propertyEnquiryId: enquiry.id,
      status: 'UPCOMING',
      assigneeUserId,
      customerUserId: enquiry.customerUserId || null,
      createdBy: enquiry.customerUserId || null,
    }, { transaction });

    const siteVisitWorkflowService = require('./siteVisitWorkflowService');
    await siteVisitWorkflowService.createFromMeeting(meeting, enquiry, transaction);

    return meeting;
  }

  async createFromWebsite(propertyUuid, data, customerUser = null) {
    const property = await propertyRepository.findByUuid(propertyUuid);
    if (!property || !property.isPublished || property.status !== 'AVAILABLE') {
      throw new Error('PROPERTY_NOT_FOUND');
    }

    return this.createEnquiryForProperty(property, data, customerUser);
  }

  async createFromAdmin(propertyId, data, actor = null) {
    const property = await propertyRepository.findById(Number(propertyId));
    if (!property) throw new Error('PROPERTY_NOT_FOUND');
    const customerUser = actor?.role === 'CUSTOMER' ? actor : null;
    return this.createEnquiryForProperty(property, data, customerUser);
  }

  async createEnquiryForProperty(property, data, customerUser = null) {
    const assignment = await salesAssignmentService.resolvePropertyAssignee(property);
    const { assigneeUserId } = assignment;
    const normalizedMobile = userService.normalizeMobile(data.mobile);

    const transaction = await sequelize.transaction();
    try {
      const record = await propertyEnquiryRepository.create({
        name: data.name.trim(),
        mobile: normalizedMobile,
        alternateMobile: data.alternateMobile ? userService.normalizeMobile(data.alternateMobile) : null,
        email: data.email || null,
        city: data.city || property.city || null,
        state: data.state || property.state || null,
        message: data.message || null,
        purpose: data.purpose || 'BUY',
        needSiteVisit: data.needSiteVisit === true || data.needSiteVisit === 'true',
        preferredSiteVisitDate: data.preferredSiteVisitDate || data.preferredDate || null,
        preferredTime: data.preferredTime || null,
        vehiclePreference: data.needSiteVisit && data.vehiclePreference === 'SELF' ? 'SELF' : 'COMPANY',
        pickupAddress: data.needSiteVisit && data.vehiclePreference !== 'SELF' ? data.pickupAddress || null : null,
        pickupLandmark: data.needSiteVisit && data.vehiclePreference !== 'SELF' ? data.pickupLandmark || null : null,
        selfArrangementConfirmed: data.needSiteVisit && data.vehiclePreference === 'SELF' && (data.selfArrangementConfirmed === true || data.selfArrangementConfirmed === 'true'),
        expectedArrivalTime: data.needSiteVisit && data.vehiclePreference === 'SELF' ? data.expectedArrivalTime || null : null,
        transportRemarks: data.needSiteVisit && data.vehiclePreference === 'SELF' ? data.transportRemarks || null : null,
        additionalNotes: data.additionalNotes || null,
        propertyId: property.id,
        assigneeUserId,
        customerUserId: customerUser?.id || null,
        assignmentSource: assignment.source,
        status: assigneeUserId ? 'ASSIGNED' : 'NEW',
      }, transaction);

      const siteVisit = await this.createSiteVisitFromEnquiry(record, property, assigneeUserId, transaction);

      await transaction.commit();

      const full = await propertyEnquiryRepository.findById(record.id);

      try {
        const leadLifecycleService = require('./leadLifecycleService');
        if (full.customerUserId) {
          await leadLifecycleService.transition({
            customerId: full.customerUserId,
            propertyId: property.id,
            newStage: 'NEW_ENQUIRY',
            sourceModule: 'PROPERTY_ENQUIRY',
            propertyEnquiryId: full.id,
            assignedSalesUserId: assigneeUserId,
            remarks: 'Customer submitted property enquiry.',
          });
          if (assigneeUserId) {
            await leadLifecycleService.transition({
              customerId: full.customerUserId,
              propertyId: property.id,
              newStage: 'SALES_ASSIGNED',
              sourceModule: 'PROPERTY_ENQUIRY',
              propertyEnquiryId: full.id,
              assignedSalesUserId: assigneeUserId,
              remarks: 'Sales representative assigned.',
            });
          }
          if (siteVisit) {
            const siteVisitWorkflowService = require('./siteVisitWorkflowService');
            const visitRequest = await siteVisitWorkflowService.ensureFromMeetingId(siteVisit.id);
            await leadLifecycleService.transition({
              customerId: full.customerUserId,
              propertyId: property.id,
              newStage: 'SITE_VISIT_REQUESTED',
              sourceModule: 'PROPERTY_ENQUIRY',
              propertyEnquiryId: full.id,
              siteVisitRequestId: visitRequest?.id || null,
              assignedSalesUserId: assigneeUserId,
              remarks: 'Site visit requested with enquiry.',
            });
          }
        }
      } catch {
        // Non-blocking lifecycle sync.
      }

      await this.notifyEnquiryStakeholders({
        enquiry: full,
        property,
        assigneeUserId,
        siteVisitCreated: Boolean(siteVisit),
        siteVisit,
      });

      return {
        ...this.toResponse(full),
        siteVisit: siteVisit
          ? {
              id: siteVisit.id,
              uuid: siteVisit.uuid,
              meetingDate: siteVisit.meetingDate,
              meetingTime: siteVisit.meetingTime,
              status: siteVisit.status,
            }
          : null,
      };
    } catch (error) {
      await transaction.rollback();
      throw error;
    }
  }

  customerEnquiryWhere(user) {
    const mobile = userService.normalizeMobile(user.mobile);
    const ownership = [{ customerUserId: user.id }];
    if (mobile) {
      ownership.push(
        sequelize.where(
          sequelize.fn(
            'RIGHT',
            sequelize.fn('REGEXP_REPLACE', sequelize.col('PropertyEnquiry.mobile'), '[^0-9]', '', 'g'),
            10
          ),
          mobile
        )
      );
    }
    return {
      deletedAt: null,
      [Op.or]: ownership,
    };
  }

  userOwnsEnquiry(user, enquiry) {
    const plain = enquiry.get ? enquiry.get({ plain: true }) : enquiry;
    if (Number(plain.customerUserId) === Number(user.id)) return true;
    const userMobile = userService.normalizeMobile(user.mobile);
    const enquiryMobile = userService.normalizeMobile(plain.mobile);
    return Boolean(userMobile && enquiryMobile && userMobile === enquiryMobile);
  }

  async enquiryHasScheduledVisit(enquiryId) {
    const count = await PartnerMeeting.count({
      where: {
        propertyEnquiryId: enquiryId,
        meetingType: 'SITE_VISIT',
        deletedAt: null,
        status: { [Op.in]: ['UPCOMING', 'COMPLETED'] },
      },
    });
    return count > 0;
  }

  enquiryInclude() {
    return [
      {
        model: Property,
        as: 'property',
        attributes: ['id', 'uuid', 'propertyTitle', 'propertyCode', 'city', 'propertyType', 'thumbnail'],
      },
      { model: User, as: 'assignee', attributes: ['id', 'name', 'mobile', 'email', 'employeeCode', 'role'] },
    ];
  }

  toCustomerEnquiryResponse(record, { hasScheduledVisit = false, siteVisit = null } = {}) {
    const base = this.toResponse(record);
    const plain = record.get ? record.get({ plain: true }) : record;
    const perms = enquiryPermissions(plain.status, hasScheduledVisit);
    return {
      ...base,
      referenceNumber: `ENQ-${String(plain.id).padStart(6, '0')}`,
      displayStatus: mapEnquiryDisplayStatus(plain.status),
      location: plain.property?.city || plain.city || null,
      propertyType: plain.property?.propertyType || null,
      canEdit: perms.canEdit,
      canDelete: perms.canDelete,
      siteVisitStatus: siteVisit?.status || null,
    };
  }

  toCustomerVisitResponse(record) {
    const plain = record.get ? record.get({ plain: true }) : record;
    const perms = visitPermissions(plain.status);
    return {
      id: plain.id,
      uuid: plain.uuid,
      referenceNumber: `SV-${String(plain.id).padStart(6, '0')}`,
      propertyTitle: plain.property?.propertyTitle || plain.ventureName || 'Property',
      propertyUuid: plain.property?.uuid || null,
      propertyType: plain.property?.propertyType || null,
      location: plain.location || plain.property?.city || null,
      date: plain.meetingDate,
      time: plain.meetingTime,
      meetingDate: plain.meetingDate,
      meetingTime: plain.meetingTime,
      status: plain.status,
      displayStatus: mapVisitDisplayStatus(plain.status, plain.assigneeUserId),
      notes: plain.remarks,
      remarks: plain.remarks,
      assignee: entityAssignmentService.toAssigneeCard(plain.assignee),
      assigneeUserId: plain.assigneeUserId,
      canEdit: perms.canEdit,
      canDelete: perms.canDelete,
      createdAt: plain.createdAt,
      updatedAt: plain.updatedAt,
    };
  }

  visitWhereForUser(user) {
    return {
      deletedAt: null,
      meetingType: 'SITE_VISIT',
      [Op.or]: [{ customerUserId: user.id }, { createdBy: user.id }],
    };
  }

  userOwnsVisit(user, visit) {
    const plain = visit.get ? visit.get({ plain: true }) : visit;
    if (Number(plain.customerUserId) === Number(user.id)) return true;
    if (Number(plain.createdBy) === Number(user.id)) return true;
    return false;
  }

  async resolveCustomerVisitKey(visitKey) {
    if (!/^\d+$/.test(String(visitKey))) return visitKey;
    const request = await SiteVisitRequest.findOne({
      where: { id: Number(visitKey), deletedAt: null },
      attributes: ['partnerMeetingId'],
    });
    if (request?.partnerMeetingId) return request.partnerMeetingId;
    return Number(visitKey);
  }

  async buildEnquiryStats(where) {
    const rows = await PropertyEnquiry.findAll({
      where,
      attributes: ['status', [sequelize.fn('COUNT', sequelize.col('id')), 'count']],
      group: ['status'],
      raw: true,
    });
    const counts = rows.reduce((acc, row) => {
      acc[row.status] = Number(row.count);
      return acc;
    }, {});
    return {
      total: Object.values(counts).reduce((sum, value) => sum + value, 0),
      pending: counts.NEW || 0,
      assigned: counts.ASSIGNED || 0,
      completed: (counts.APPROVED || 0) + (counts.CONVERTED || 0),
      closed: counts.CLOSED || 0,
    };
  }

  async buildVisitStats(where) {
    const [total, pending, scheduled, completed, cancelled] = await Promise.all([
      PartnerMeeting.count({ where }),
      PartnerMeeting.count({ where: { ...where, status: 'UPCOMING', assigneeUserId: null } }),
      PartnerMeeting.count({ where: { ...where, status: 'UPCOMING', assigneeUserId: { [Op.ne]: null } } }),
      PartnerMeeting.count({ where: { ...where, status: 'COMPLETED' } }),
      PartnerMeeting.count({ where: { ...where, status: 'CANCELLED' } }),
    ]);
    return { total, pending, scheduled, completed, cancelled };
  }

  async listForCustomer(user, query = {}) {
    const { page, limit, offset } = parsePagination(query);
    const order = parseSort(query);
    const where = this.customerEnquiryWhere(user);

    if (query.status) {
      const statuses = enquiryDbStatusesForFilter(query.status);
      if (statuses?.length) where.status = { [Op.in]: statuses };
    }
    if (query.assigneeUserId) {
      where.assigneeUserId = Number(query.assigneeUserId);
    }
    if (query.dateFrom || query.dateTo) {
      where.createdAt = {};
      if (query.dateFrom) where.createdAt[Op.gte] = new Date(query.dateFrom);
      if (query.dateTo) where.createdAt[Op.lte] = new Date(`${query.dateTo}T23:59:59.999Z`);
    }

    const propertyInclude = {
      model: Property,
      as: 'property',
      attributes: ['id', 'uuid', 'propertyTitle', 'propertyCode', 'city', 'propertyType', 'thumbnail'],
    };
    const propertyWhere = {};
    if (query.location) {
      propertyWhere.city = { [Op.iLike]: `%${String(query.location).trim()}%` };
    }
    if (query.propertyType) {
      propertyWhere.propertyType = { [Op.iLike]: `%${String(query.propertyType).trim()}%` };
    }
    if (Object.keys(propertyWhere).length) {
      propertyInclude.where = propertyWhere;
      propertyInclude.required = true;
    }

    const search = String(query.search || '').trim();
    const andClauses = [where];
    if (search) {
      andClauses.push({
        [Op.or]: [
          { name: { [Op.iLike]: `%${search}%` } },
          { message: { [Op.iLike]: `%${search}%` } },
          { city: { [Op.iLike]: `%${search}%` } },
          sequelize.where(sequelize.cast(sequelize.col('PropertyEnquiry.id'), 'varchar'), { [Op.iLike]: `%${search.replace(/^ENQ-/i, '')}%` }),
          { '$property.propertyTitle$': { [Op.iLike]: `%${search}%` } },
          { '$property.city$': { [Op.iLike]: `%${search}%` } },
        ],
      });
    }

    const finalWhere = andClauses.length === 1 ? where : { [Op.and]: andClauses };
    const include = [
      propertyInclude,
      { model: User, as: 'assignee', attributes: ['id', 'name', 'mobile', 'email', 'employeeCode', 'role'] },
    ];

    const [stats, { count, rows }] = await Promise.all([
      this.buildEnquiryStats(where),
      PropertyEnquiry.findAndCountAll({
        where: finalWhere,
        include,
        distinct: true,
        order: [['createdAt', order]],
        limit,
        offset,
      }),
    ]);

    const visitFlags = await Promise.all(rows.map((row) => this.enquiryHasScheduledVisit(row.id)));
    return {
      items: rows.map((row, index) => this.toCustomerEnquiryResponse(row, { hasScheduledVisit: visitFlags[index] })),
      stats,
      pagination: buildPaginationMeta(count, page, limit),
      meta: buildPaginationMeta(count, page, limit),
    };
  }

  async getEnquiryForCustomer(user, enquiryKey) {
    const where = this.customerEnquiryWhere(user);
    if (/^\d+$/.test(String(enquiryKey))) where.id = Number(enquiryKey);
    else where.uuid = String(enquiryKey);

    const record = await PropertyEnquiry.findOne({
      where,
      include: this.enquiryInclude(),
    });
    if (!record || !this.userOwnsEnquiry(user, record)) return null;

    const siteVisit = await PartnerMeeting.findOne({
      where: {
        propertyEnquiryId: record.id,
        meetingType: 'SITE_VISIT',
        deletedAt: null,
      },
      include: [{ model: User, as: 'assignee', attributes: ['id', 'name', 'mobile', 'email', 'employeeCode', 'role'] }],
      order: [['createdAt', 'DESC']],
    });

    const hasScheduledVisit = Boolean(siteVisit);
    return {
      ...this.toCustomerEnquiryResponse(record, { hasScheduledVisit, siteVisit }),
      timeline: buildEnquiryTimeline(record.get({ plain: true }), siteVisit?.get?.({ plain: true }) || siteVisit),
      siteVisit: siteVisit ? this.toCustomerVisitResponse(siteVisit) : null,
      notes: record.additionalNotes || record.message,
    };
  }

  async updateEnquiryForCustomer(user, enquiryKey, data) {
    const record = await this.getEnquiryRecordForCustomer(user, enquiryKey);
    if (!record) throw new Error('ENQUIRY_NOT_FOUND');

    const hasScheduledVisit = await this.enquiryHasScheduledVisit(record.id);
    const perms = enquiryPermissions(record.status, hasScheduledVisit);
    if (!perms.canEdit) throw new Error('ENQUIRY_NOT_EDITABLE');

    const payload = {};
    ['name', 'email', 'mobile', 'alternateMobile', 'city', 'state', 'message', 'purpose', 'preferredSiteVisitDate', 'preferredTime', 'additionalNotes'].forEach((field) => {
      if (data[field] !== undefined) payload[field] = data[field];
    });
    if (data.needSiteVisit !== undefined) payload.needSiteVisit = Boolean(data.needSiteVisit);

    await PropertyEnquiry.update(payload, { where: { id: record.id } });
    return this.getEnquiryForCustomer(user, record.id);
  }

  async softDeleteEnquiryForCustomer(user, enquiryKey) {
    const record = await this.getEnquiryRecordForCustomer(user, enquiryKey);
    if (!record) throw new Error('ENQUIRY_NOT_FOUND');
    if (record.status !== 'NEW') throw new Error('ENQUIRY_NOT_DELETABLE');

    await PropertyEnquiry.update(
      { deletedAt: new Date(), status: 'CLOSED' },
      { where: { id: record.id } }
    );
    return { id: record.id, deleted: true };
  }

  async getEnquiryRecordForCustomer(user, enquiryKey) {
    const where = this.customerEnquiryWhere(user);
    if (/^\d+$/.test(String(enquiryKey))) where.id = Number(enquiryKey);
    else where.uuid = String(enquiryKey);
    const record = await PropertyEnquiry.findOne({ where });
    if (!record || !this.userOwnsEnquiry(user, record)) return null;
    return record.get({ plain: true });
  }

  async listSiteVisitsForCustomer(user, query = {}) {
    const { page, limit, offset } = parsePagination(query);
    const order = parseSort(query);
    const where = this.visitWhereForUser(user);

    if (query.status) {
      const statuses = visitDbStatusesForFilter(query.status);
      if (statuses?.length) where.status = { [Op.in]: statuses };
    }
    if (query.assigneeUserId) where.assigneeUserId = Number(query.assigneeUserId);
    if (query.dateFrom || query.dateTo) {
      where.meetingDate = {};
      if (query.dateFrom) where.meetingDate[Op.gte] = query.dateFrom;
      if (query.dateTo) where.meetingDate[Op.lte] = query.dateTo;
    }
    if (query.location) {
      where.location = { [Op.iLike]: `%${String(query.location).trim()}%` };
    }

    const include = [
      {
        model: Property,
        as: 'property',
        attributes: ['id', 'uuid', 'propertyTitle', 'city', 'propertyType'],
        ...(query.propertyType ? { where: { propertyType: { [Op.iLike]: `%${query.propertyType}%` } }, required: true } : {}),
      },
      { model: User, as: 'assignee', attributes: ['id', 'name', 'mobile', 'email', 'employeeCode', 'role'] },
    ];

    const search = String(query.search || '').trim();
    let finalWhere = where;
    if (search) {
      finalWhere = {
        [Op.and]: [
          where,
          {
            [Op.or]: [
              { location: { [Op.iLike]: `%${search}%` } },
              { remarks: { [Op.iLike]: `%${search}%` } },
              sequelize.where(sequelize.cast(sequelize.col('PartnerMeeting.id'), 'varchar'), { [Op.iLike]: `%${search.replace(/^SV-/i, '')}%` }),
              { '$property.propertyTitle$': { [Op.iLike]: `%${search}%` } },
            ],
          },
        ],
      };
    }

    const [stats, { count, rows }] = await Promise.all([
      this.buildVisitStats(where),
      PartnerMeeting.findAndCountAll({
        where: finalWhere,
        include,
        distinct: true,
        order: [['meetingDate', order], ['createdAt', order]],
        limit,
        offset,
      }),
    ]);

    return {
      items: rows.map((row) => this.toCustomerVisitResponse(row)),
      stats,
      pagination: buildPaginationMeta(count, page, limit),
    };
  }

  async getSiteVisitForCustomer(user, visitKey) {
    const resolvedKey = await this.resolveCustomerVisitKey(visitKey);
    const where = this.visitWhereForUser(user);
    if (/^\d+$/.test(String(resolvedKey))) where.id = Number(resolvedKey);
    else where.uuid = String(resolvedKey);

    const record = await PartnerMeeting.findOne({
      where,
      include: [
        { model: Property, as: 'property', attributes: ['id', 'uuid', 'propertyTitle', 'city', 'propertyType', 'address'] },
        { model: User, as: 'assignee', attributes: ['id', 'name', 'mobile', 'email', 'employeeCode', 'role'] },
      ],
    });
    if (!record || !this.userOwnsVisit(user, record)) return null;

    return {
      ...this.toCustomerVisitResponse(record),
      timeline: buildVisitTimeline(record.get({ plain: true })),
      property: record.property?.get?.({ plain: true }) || record.property || null,
    };
  }

  async updateSiteVisitForCustomer(user, visitKey, data) {
    const resolvedKey = await this.resolveCustomerVisitKey(visitKey);
    const where = this.visitWhereForUser(user);
    if (/^\d+$/.test(String(resolvedKey))) where.id = Number(resolvedKey);
    else where.uuid = String(resolvedKey);

    const record = await PartnerMeeting.findOne({ where });
    if (!record || !this.userOwnsVisit(user, record)) throw new Error('SITE_VISIT_NOT_FOUND');
    if (record.status !== 'UPCOMING') throw new Error('SITE_VISIT_NOT_EDITABLE');

    const payload = {};
    if (data.meetingDate !== undefined || data.date !== undefined) payload.meetingDate = data.meetingDate || data.date;
    if (data.meetingTime !== undefined || data.time !== undefined) payload.meetingTime = data.meetingTime || data.time;
    if (data.remarks !== undefined || data.notes !== undefined) payload.remarks = data.remarks ?? data.notes;

    await PartnerMeeting.update(payload, { where: { id: record.id } });
    return this.getSiteVisitForCustomer(user, record.id);
  }

  async softDeleteSiteVisitForCustomer(user, visitKey) {
    const resolvedKey = await this.resolveCustomerVisitKey(visitKey);
    const where = this.visitWhereForUser(user);
    if (/^\d+$/.test(String(resolvedKey))) where.id = Number(resolvedKey);
    else where.uuid = String(resolvedKey);

    const record = await PartnerMeeting.findOne({ where });
    if (!record || !this.userOwnsVisit(user, record)) throw new Error('SITE_VISIT_NOT_FOUND');
    if (record.status !== 'UPCOMING') throw new Error('SITE_VISIT_NOT_DELETABLE');

    await PartnerMeeting.update(
      { deletedAt: new Date(), status: 'CANCELLED' },
      { where: { id: record.id } }
    );
    return { id: record.id, deleted: true };
  }

  async list(query = {}) {
    const result = await propertyEnquiryRepository.findAndCount(query);
    return {
      items: result.rows.map((item) => this.toResponse(item)),
      meta: result.meta,
    };
  }

  async getById(id) {
    const record = await propertyEnquiryRepository.findById(id);
    if (!record) throw new Error('ENQUIRY_NOT_FOUND');
    return this.toResponse(record);
  }

  async update(id, data) {
    const payload = {};
    if (data.status !== undefined) payload.status = data.status;
    if (data.assigneeUserId !== undefined) {
      payload.assigneeUserId = data.assigneeUserId || null;
    }

    const record = await propertyEnquiryRepository.updateById(id, payload);
    if (!record) throw new Error('ENQUIRY_NOT_FOUND');
    return this.toResponse(record);
  }
}

module.exports = new PropertyEnquiryService();
