'use strict';

const { sequelize, User } = require('../models');

const propertyBookingRepository = require('../repositories/propertyBookingRepository');

const propertyRepository = require('../repositories/propertyRepository');

const entityAssignmentService = require('./entityAssignmentService');

const propertyService = require('./propertyService');
const appNotificationService = require('./appNotificationService');
const { ROLES } = require('../constants/hierarchy');



class PropertyBookingService {

  toResponse(record) {

    const plain = record.get ? record.get({ plain: true }) : record;

    return {

      id: plain.id,

      uuid: plain.uuid,

      customerName: plain.customerName,

      mobile: plain.mobile,

      email: plain.email,

      preferredVisitDate: plain.preferredVisitDate,

      comments: plain.comments,

      status: plain.status,

      propertyId: plain.propertyId,

      assigneeUserId: plain.assigneeUserId,

      createdAt: plain.createdAt,

      updatedAt: plain.updatedAt,

      property: plain.property

        ? {

            id: plain.property.id,

            uuid: plain.property.uuid,

            propertyTitle: plain.property.propertyTitle,

            propertyCode: plain.property.propertyCode,

            city: plain.property.city

          }

        : null,

      assignee: entityAssignmentService.toAssigneeCard(plain.assignee),

    };

  }



  async createFromWebsite(propertyUuid, data) {

    const property = await propertyRepository.findByUuid(propertyUuid);

    if (!property || !property.isPublished || property.status !== 'AVAILABLE') {

      throw new Error('PROPERTY_NOT_FOUND');

    }



    const assignment = await entityAssignmentService.getForEntity('PROPERTY', property.id);

    const { assigneeUserId } = propertyService.getAssignmentIds(property, assignment);



    const transaction = await sequelize.transaction();

    try {

      const record = await propertyBookingRepository.create({

        customerName: data.customerName,

        mobile: data.mobile,

        email: data.email || null,

        preferredVisitDate: data.preferredVisitDate || null,

        comments: data.comments || null,

        propertyId: property.id,

        assigneeUserId,

        status: 'PENDING'

      }, transaction);

      await appNotificationService.notifyAdmins({
        eventType: 'BOOKING_CREATED',
        title: 'New Booking Request',
        message: `${data.customerName} requested a visit for "${property.propertyTitle}".`,
        level: 'INFO',
        priority: 'HIGH',
        entityType: 'PROPERTY_BOOKING',
        entityId: record.id,
      }, transaction);

      if (assigneeUserId) {
        const assignee = await User.findByPk(assigneeUserId, { transaction });
        if (assignee) {
          await appNotificationService.notify({
            eventType: 'BOOKING_CREATED',
            recipientUserId: assignee.id,
            recipientRole: assignee.role,
            title: 'New Booking Request',
            message: `${data.customerName} requested a visit for "${property.propertyTitle}".`,
            level: 'INFO',
            priority: 'HIGH',
            entityType: 'PROPERTY_BOOKING',
            entityId: record.id,
          }, transaction);
        }
      }

      await transaction.commit();

      return this.toResponse(await propertyBookingRepository.findById(record.id));

    } catch (error) {

      await transaction.rollback();

      throw error;

    }

  }



  async list(query = {}) {

    const result = await propertyBookingRepository.findAndCount(query);

    return {

      items: result.rows.map((item) => this.toResponse(item)),

      meta: result.meta

    };

  }



  async getById(id) {

    const record = await propertyBookingRepository.findById(id);

    if (!record) throw new Error('BOOKING_NOT_FOUND');

    return this.toResponse(record);

  }



  async update(id, data) {

    const payload = {};

    if (data.status !== undefined) payload.status = data.status;

    if (data.preferredVisitDate !== undefined) payload.preferredVisitDate = data.preferredVisitDate;

    if (data.comments !== undefined) payload.comments = data.comments;



    const record = await propertyBookingRepository.updateById(id, payload);

    if (!record) throw new Error('BOOKING_NOT_FOUND');

    return this.toResponse(record);

  }

}



module.exports = new PropertyBookingService();

