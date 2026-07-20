'use strict';

const { sequelize, User, PartnerLead, PartnerMeeting } = require('../models');
const salesCrmService = require('./salesCrmService');
const { ROLES } = require('../constants/hierarchy');

class SiteVisitService {
  toResponse(lead, meeting) {
    return {
      leadId: lead.id,
      leadUuid: lead.uuid,
      leadCode: lead.leadCode,
      meetingId: meeting.id,
      meetingUuid: meeting.uuid,
      name: lead.name,
      mobile: lead.mobile,
      propertyInterest: lead.ventureName,
      preferredDate: meeting.meetingDate,
      status: lead.status,
    };
  }

  async createFromWebsite(data) {
    const normalizedMobile = String(data.mobile).replace(/\D/g, '');
    const remarks = [data.message?.trim(), data.propertyInterest ? `Property interest: ${data.propertyInterest}` : null]
      .filter(Boolean)
      .join('\n');

    const tx = await sequelize.transaction();
    try {
      const leadCode = await salesCrmService.generateCode('LEAD', PartnerLead, 'leadCode', tx);
      const lead = await PartnerLead.create({
        leadCode,
        name: data.name.trim(),
        mobile: normalizedMobile,
        source: 'Website Site Visit',
        status: 'SITE_VISIT_SCHEDULED',
        ventureName: data.propertyInterest,
        ventureRef: data.propertyTypeId ? String(data.propertyTypeId) : null,
        remarks: remarks || null,
        expectedCloseDate: data.preferredDate,
        assigneeUserId: null,
        createdBy: null,
      }, { transaction: tx });

      const meeting = await PartnerMeeting.create({
        title: `Site Visit — ${data.name.trim()}`,
        meetingType: 'SITE_VISIT',
        meetingDate: data.preferredDate,
        meetingTime: data.preferredTime || '10:00',
        location: 'To be confirmed',
        remarks: remarks || null,
        ventureName: data.propertyInterest,
        ventureRef: data.propertyTypeId ? String(data.propertyTypeId) : null,
        status: 'UPCOMING',
        assigneeUserId: null,
        createdBy: null,
      }, { transaction: tx });

      const admins = await User.findAll({
        where: { role: ROLES.ADMIN, status: 'ACTIVE' },
        attributes: ['id', 'role'],
        transaction: tx,
      });

      for (const admin of admins) {
        // eslint-disable-next-line no-await-in-loop
        await salesCrmService.createNotification({
          type: 'SITE_VISIT_REQUESTED',
          recipientType: admin.role,
          recipientId: admin.id,
          title: 'New Site Visit Request',
          message: `${data.name.trim()} requested a site visit on ${data.preferredDate}.`,
          metadata: {
            leadId: lead.id,
            meetingId: meeting.id,
            entityType: 'MEETING',
            entityId: meeting.id,
          },
          createdBy: null,
        }, tx);
      }

      await tx.commit();
      return this.toResponse(lead, meeting);
    } catch (error) {
      await tx.rollback();
      throw error;
    }
  }
}

module.exports = new SiteVisitService();
