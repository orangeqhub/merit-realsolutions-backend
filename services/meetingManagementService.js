'use strict';

const { Op } = require('sequelize');
const {
  sequelize,
  PartnerMeeting,
  PartnerMeetingParticipant,
  PartnerMeetingReminderLog,
  PartnerNotification,
  PartnerLead,
  User,
  Property,
} = require('../models');
const appNotificationService = require('./appNotificationService');
const leadLifecycleService = require('./leadLifecycleService');
const { ROLES, SALES_ROLES } = require('../constants/hierarchy');
const {
  DEFAULT_REMINDER_STAGES,
  MEETING_OUTCOMES,
  REMINDER_STAGE_CONFIG,
  OUTCOME_TO_LIFECYCLE,
  OUTCOME_TO_LEAD_STATUS,
} = require('../constants/meetingReminders');
const { buildWhatsAppUrl, buildMeetingWhatsAppMessage } = require('../utils/whatsappMessage');

const ASSIGNEE_ATTRS = ['id', 'name', 'role', 'employeeCode', 'mobile'];
const MEETING_INCLUDE = [
  { model: User, as: 'assignee', attributes: ASSIGNEE_ATTRS },
  { model: User, as: 'customer', attributes: ['id', 'name', 'mobile', 'email'] },
  { model: Property, as: 'property', attributes: ['id', 'propertyTitle', 'uuid'] },
  {
    model: PartnerMeetingParticipant,
    as: 'participants',
    include: [{ model: User, as: 'user', attributes: ASSIGNEE_ATTRS }],
  },
];

class MeetingManagementService {
  getMeetingDateTime(meeting) {
    const [hours, minutes] = String(meeting.meetingTime || '00:00').split(':').map(Number);
    const value = new Date(meeting.meetingDate);
    value.setHours(hours || 0, minutes || 0, 0, 0);
    return value;
  }

  normalizePayload(payload = {}) {
    const {
      assignAll,
      assigneeUserIds,
      assigneeUserId,
      customerId,
      customerUserId,
      sendNotification,
      notifyInApp,
      ...rest
    } = payload;

    return {
      ...rest,
      customerUserId: customerUserId ?? customerId ?? null,
      assignAll: assignAll === true || assignAll === 'true',
      assigneeUserIds: Array.isArray(assigneeUserIds)
        ? assigneeUserIds.map(Number).filter(Boolean)
        : null,
      assigneeUserId: assigneeUserId != null && assigneeUserId !== ''
        ? Number(assigneeUserId)
        : null,
      notifyInApp: notifyInApp !== false && sendNotification !== false,
      sendEmail: payload.sendEmail === true || payload.sendEmail === 'true',
      sendWhatsApp: payload.sendWhatsApp === true || payload.sendWhatsApp === 'true',
      reminderStages: Array.isArray(payload.reminderStages) && payload.reminderStages.length
        ? payload.reminderStages
        : DEFAULT_REMINDER_STAGES,
    };
  }

  async resolveAssigneeIds(payload = {}) {
    if (payload.assignAll) {
      const rows = await User.findAll({
        where: { role: { [Op.in]: SALES_ROLES }, status: 'ACTIVE' },
        attributes: ['id'],
        order: [['name', 'ASC']],
      });
      return rows.map((row) => row.id);
    }
    if (payload.assigneeUserIds?.length) {
      return [...new Set(payload.assigneeUserIds.map(Number).filter(Boolean))];
    }
    if (payload.assigneeUserId) {
      return [Number(payload.assigneeUserId)];
    }
    return [];
  }

  async loadMeeting(id, transaction = null) {
    const meeting = await PartnerMeeting.findByPk(id, {
      include: MEETING_INCLUDE,
      transaction,
    });
    if (!meeting) throw new Error('MEETING_NOT_FOUND');
    return meeting;
  }

  async getRecipients(meeting, transaction = null) {
    const recipients = [];
    const participants = meeting.participants?.length
      ? meeting.participants
      : await PartnerMeetingParticipant.findAll({
        where: { meetingId: meeting.id },
        include: [{ model: User, as: 'user', attributes: ASSIGNEE_ATTRS }],
        transaction,
      });

    for (const participant of participants) {
      if (participant.user) {
        recipients.push({ id: participant.user.id, role: participant.user.role, user: participant.user });
      }
    }

    if (meeting.customerUserId) {
      const customer = meeting.customer || await User.findByPk(meeting.customerUserId, { transaction });
      if (customer && !recipients.some((row) => row.id === customer.id)) {
        recipients.push({ id: customer.id, role: customer.role, user: customer });
      }
    }

    const admins = await User.findAll({
      where: { role: ROLES.ADMIN, status: 'ACTIVE' },
      attributes: ['id', 'role', 'name', 'mobile', 'email'],
      transaction,
    });
    for (const admin of admins) {
      if (!recipients.some((row) => row.id === admin.id)) {
        recipients.push({ id: admin.id, role: admin.role, user: admin });
      }
    }

    return recipients;
  }

  buildMeetingMetadata(meeting, extra = {}) {
    const plain = meeting.get ? meeting.get({ plain: true }) : meeting;
    return {
      meetingId: plain.id,
      entityType: 'MEETING',
      entityId: plain.id,
      meetingTitle: plain.title,
      meetingDate: plain.meetingDate,
      meetingTime: plain.meetingTime,
      customerName: plain.customer?.name || null,
      customerId: plain.customerUserId || null,
      propertyTitle: plain.property?.propertyTitle || plain.ventureName || plain.location || null,
      propertyId: plain.propertyId || null,
      agenda: plain.agenda || plain.remarks || null,
      location: plain.location || null,
      meetLink: plain.meetLink || null,
      ...extra,
    };
  }

  async reminderAlreadySent(meetingId, recipientId, reminderStage, transaction = null) {
    const existing = await PartnerMeetingReminderLog.findOne({
      where: { meetingId, recipientId, reminderStage },
      transaction,
    });
    return !!existing;
  }

  async sendMeetingNotification({
    meeting,
    recipient,
    eventType,
    reminderStage,
    title,
    message,
    createdBy,
    showBanner,
    showPopup,
    priority,
    transaction,
  }) {
    const stageKey = reminderStage || (eventType === 'MEETING_SCHEDULED' ? 'SCHEDULED' : eventType);
    if (await this.reminderAlreadySent(meeting.id, recipient.id, stageKey, transaction)) {
      return null;
    }

    await PartnerNotification.update(
      { showBanner: false, isRead: true },
      {
        where: {
          recipientId: recipient.id,
          entityType: 'MEETING',
          entityId: meeting.id,
          showBanner: true,
          isRead: false,
        },
        transaction,
      }
    );

    const metadata = this.buildMeetingMetadata(meeting, {
      reminderStage: stageKey,
      showPopup: showPopup || stageKey === 'AT_TIME',
      notificationType: eventType,
    });

    const notification = await appNotificationService.notify({
      eventType,
      recipientUserId: recipient.id,
      recipientRole: recipient.role,
      senderUserId: createdBy,
      title,
      message,
      entityType: 'MEETING',
      entityId: meeting.id,
      showBanner: showBanner ?? !showPopup,
      priority: priority || 'MEDIUM',
      metadata,
    }, transaction);

    await PartnerMeetingReminderLog.create({
      meetingId: meeting.id,
      recipientId: recipient.id,
      recipientRole: recipient.role,
      reminderStage: stageKey,
      notificationId: notification.id,
    }, { transaction });

    return notification;
  }

  async notifyMeetingScheduled(meeting, createdBy, transaction) {
    if (!meeting.notifyInApp) return [];
    const recipients = await this.getRecipients(meeting, transaction);
    const rows = [];
    for (const recipient of recipients) {
      // eslint-disable-next-line no-await-in-loop
      const row = await this.sendMeetingNotification({
        meeting,
        recipient,
        eventType: 'MEETING_SCHEDULED',
        reminderStage: 'SCHEDULED',
        title: 'Meeting Scheduled',
        message: `"${meeting.title}" is scheduled on ${meeting.meetingDate} at ${meeting.meetingTime}.`,
        createdBy,
        showBanner: true,
        priority: 'HIGH',
        transaction,
      });
      if (row) rows.push(row);
    }
    return rows;
  }

  buildWhatsAppLinks(meeting, recipients) {
    if (!meeting.sendWhatsApp) return [];
    const creator = meeting.creator || meeting.assignee;
    const message = buildMeetingWhatsAppMessage({
      customerName: meeting.customer?.name,
      salesName: creator?.name,
      meetingTitle: meeting.title,
      meetingDate: meeting.meetingDate,
      meetingTime: meeting.meetingTime,
      propertyTitle: meeting.property?.propertyTitle || meeting.ventureName,
      location: meeting.location,
      agenda: meeting.agenda || meeting.remarks,
      meetLink: meeting.meetLink,
    });

    return recipients
      .filter((recipient) => recipient.user?.mobile)
      .map((recipient) => ({
        userId: recipient.id,
        name: recipient.user.name,
        mobile: recipient.user.mobile,
        url: buildWhatsAppUrl(recipient.user.mobile, message),
      }))
      .filter((row) => row.url);
  }

  async createMeeting(payload, createdBy) {
    const normalized = this.normalizePayload(payload);
    const assigneeIds = await this.resolveAssigneeIds(normalized);
    const meetingFields = { ...normalized };
    delete meetingFields.assignAll;
    delete meetingFields.assigneeUserIds;
    delete meetingFields.assigneeUserId;

    const primaryAssigneeId = assigneeIds[0] || null;
    meetingFields.assigneeUserId = primaryAssigneeId;
    meetingFields.createdBy = createdBy;
    meetingFields.scheduledAt = new Date();
    if (!meetingFields.agenda && meetingFields.remarks) {
      meetingFields.agenda = meetingFields.remarks;
    }

    const tx = await sequelize.transaction();
    try {
      const meeting = await PartnerMeeting.create(meetingFields, { transaction: tx });

      const participantUsers = assigneeIds.length
        ? await User.findAll({ where: { id: { [Op.in]: assigneeIds } }, transaction: tx })
        : [];

      for (const user of participantUsers) {
        // eslint-disable-next-line no-await-in-loop
        await PartnerMeetingParticipant.create({
          meetingId: meeting.id,
          userId: user.id,
          role: user.role,
        }, { transaction: tx });
      }

      const loaded = await this.loadMeeting(meeting.id, tx);
      await this.notifyMeetingScheduled(loaded, createdBy, tx);

      if (meeting.sendEmail) {
        const recipients = await this.getRecipients(loaded, tx);
        console.log(`[meeting] Email notification queued for meeting #${meeting.id} (${recipients.length} recipients).`);
      }

      await tx.commit();

      const finalMeeting = await this.loadMeeting(meeting.id);
      const recipients = await this.getRecipients(finalMeeting);
      return {
        meeting: finalMeeting,
        participantCount: participantUsers.length,
        whatsappLinks: this.buildWhatsAppLinks(finalMeeting, recipients),
      };
    } catch (error) {
      await tx.rollback();
      throw error;
    }
  }

  async listMeetings(query = {}) {
    const where = {};
    if (query.status) where.status = query.status;
    if (query.date) where.meetingDate = query.date;

    const include = [
      { model: User, as: 'assignee', attributes: ASSIGNEE_ATTRS },
      { model: User, as: 'customer', attributes: ['id', 'name', 'mobile', 'email'] },
      { model: Property, as: 'property', attributes: ['id', 'propertyTitle', 'uuid'] },
      {
        model: PartnerMeetingParticipant,
        as: 'participants',
        ...(query.assigneeUserId
          ? { where: { userId: Number(query.assigneeUserId) }, required: true }
          : {}),
        include: [{ model: User, as: 'user', attributes: ASSIGNEE_ATTRS }],
      },
    ];

    return PartnerMeeting.findAll({
      where,
      include,
      order: [['meetingDate', 'ASC'], ['meetingTime', 'ASC']],
    });
  }

  async clearReminderLogs(meetingId, transaction = null) {
    await PartnerMeetingReminderLog.destroy({ where: { meetingId }, transaction });
  }

  async notifyMeetingUpdated(meeting, updatedBy, transaction = null) {
    const recipients = await this.getRecipients(meeting, transaction);
    for (const recipient of recipients) {
      // eslint-disable-next-line no-await-in-loop
      await this.sendMeetingNotification({
        meeting,
        recipient,
        eventType: 'MEETING_UPDATED',
        reminderStage: 'UPDATED',
        title: 'Meeting Updated',
        message: `"${meeting.title}" has been updated — ${meeting.meetingDate} at ${meeting.meetingTime}.`,
        createdBy: updatedBy,
        showBanner: true,
        priority: 'HIGH',
        transaction,
      });
    }
  }

  async updateMeeting(id, payload, updatedBy = null) {
    const meeting = await this.loadMeeting(id);

    if (payload.status === 'CANCELLED' && meeting.status !== 'CANCELLED') {
      return this.cancelMeeting(id, updatedBy, payload.outcomeNotes || payload.remarks);
    }

    if (payload.status === 'COMPLETED' && meeting.status !== 'COMPLETED') {
      if (!payload.outcome) throw new Error('MEETING_OUTCOME_REQUIRED');
      return this.completeMeeting(
        id,
        { outcome: payload.outcome, outcomeNotes: payload.outcomeNotes },
        { id: updatedBy }
      );
    }

    const rescheduled = (payload.meetingDate && payload.meetingDate !== meeting.meetingDate)
      || (payload.meetingTime && payload.meetingTime !== meeting.meetingTime);

    const normalized = this.normalizePayload(payload);
    const updates = { ...normalized };
    delete updates.assignAll;
    delete updates.assigneeUserIds;
    delete updates.assigneeUserId;

    if (normalized.assigneeUserIds || normalized.assignAll || normalized.assigneeUserId) {
      const assigneeIds = await this.resolveAssigneeIds(normalized);
      updates.assigneeUserId = assigneeIds[0] || meeting.assigneeUserId;
    }

    await meeting.update(updates);

    if (normalized.assigneeUserIds || normalized.assignAll || normalized.assigneeUserId) {
      const assigneeIds = await this.resolveAssigneeIds(normalized);
      await PartnerMeetingParticipant.destroy({ where: { meetingId: meeting.id } });
      const users = assigneeIds.length
        ? await User.findAll({ where: { id: { [Op.in]: assigneeIds } } })
        : [];
      for (const user of users) {
        // eslint-disable-next-line no-await-in-loop
        await PartnerMeetingParticipant.create({
          meetingId: meeting.id,
          userId: user.id,
          role: user.role,
        });
      }
    }

    if (rescheduled) {
      await this.clearReminderLogs(meeting.id);
    }

    const reloaded = await this.loadMeeting(meeting.id);
    if (rescheduled || payload.location != null || payload.meetLink != null || payload.agenda != null || payload.title) {
      await this.notifyMeetingUpdated(reloaded, updatedBy);
    }

    return reloaded;
  }

  async completeMeeting(id, { outcome, outcomeNotes }, actor = null) {
    if (!MEETING_OUTCOMES.includes(outcome)) throw new Error('INVALID_MEETING_OUTCOME');

    const meeting = await this.loadMeeting(id);
    if (meeting.status === 'COMPLETED') return meeting;

    const tx = await sequelize.transaction();
    try {
      await meeting.update({
        status: 'COMPLETED',
        outcome,
        outcomeNotes: outcomeNotes || null,
      }, { transaction: tx });

      await PartnerNotification.update(
        { showBanner: false, isRead: true },
        { where: { entityType: 'MEETING', entityId: meeting.id }, transaction: tx }
      );

      if (meeting.customerUserId && meeting.propertyId) {
        const lifecycleStage = OUTCOME_TO_LIFECYCLE[outcome];
        if (lifecycleStage) {
          await leadLifecycleService.transition({
            customerId: meeting.customerUserId,
            propertyId: meeting.propertyId,
            newStage: lifecycleStage,
            actor,
            remarks: outcomeNotes || `Meeting outcome: ${outcome.replace(/_/g, ' ')}`,
            sourceModule: 'MEETING',
            metadata: { meetingId: meeting.id, outcome },
            assignedSalesUserId: meeting.assigneeUserId,
            propertyEnquiryId: meeting.propertyEnquiryId,
            transaction: tx,
          });
        }
      }

      if (meeting.propertyEnquiryId) {
        const lead = await PartnerLead.findOne({
          where: { propertyEnquiryId: meeting.propertyEnquiryId },
          transaction: tx,
        });
        const leadStatus = OUTCOME_TO_LEAD_STATUS[outcome];
        if (lead && leadStatus) {
          await lead.update({ status: leadStatus }, { transaction: tx });
        }
      }

      await tx.commit();
      return this.loadMeeting(id);
    } catch (error) {
      await tx.rollback();
      throw error;
    }
  }

  async cancelMeeting(id, actorId, reason = null) {
    const meeting = await this.loadMeeting(id);
    if (meeting.status === 'CANCELLED') return meeting;

    await meeting.update({ status: 'CANCELLED', outcomeNotes: reason || meeting.outcomeNotes });
    await PartnerNotification.update(
      { showBanner: false, isRead: true },
      { where: { entityType: 'MEETING', entityId: meeting.id, showBanner: true } }
    );

    const recipients = await this.getRecipients(meeting);
    for (const recipient of recipients) {
      if (await this.reminderAlreadySent(meeting.id, recipient.id, 'CANCELLED')) continue;
      // eslint-disable-next-line no-await-in-loop
      await this.sendMeetingNotification({
        meeting,
        recipient,
        eventType: 'MEETING_CANCELLED',
        reminderStage: 'CANCELLED',
        title: 'Meeting Cancelled',
        message: `"${meeting.title}" on ${meeting.meetingDate} has been cancelled.`,
        createdBy: actorId,
        showBanner: false,
        priority: 'HIGH',
      });
    }

    return this.loadMeeting(id);
  }

  async rescheduleMeeting(id, payload, actorId) {
    const meeting = await this.loadMeeting(id);
    await meeting.update({
      meetingDate: payload.meetingDate || meeting.meetingDate,
      meetingTime: payload.meetingTime || meeting.meetingTime,
      location: payload.location ?? meeting.location,
      meetLink: payload.meetLink ?? meeting.meetLink,
      agenda: payload.agenda ?? meeting.agenda,
      status: 'UPCOMING',
    });
    await this.clearReminderLogs(meeting.id);
    const reloaded = await this.loadMeeting(meeting.id);
    await this.notifyMeetingUpdated(reloaded, actorId);
    return reloaded;
  }

  async snoozePopup(meetingId, actor, minutes = 10) {
    const participant = await PartnerMeetingParticipant.findOne({
      where: { meetingId, userId: actor.id },
    });
    const snoozedUntil = new Date(Date.now() + minutes * 60 * 1000);
    if (participant) {
      await participant.update({ popupSnoozedUntil: snoozedUntil });
    }
    await PartnerNotification.update(
      { isRead: true, showBanner: false },
      {
        where: {
          recipientId: actor.id,
          entityType: 'MEETING',
          entityId: meetingId,
          isRead: false,
        },
      }
    );
    return { snoozedUntil };
  }

  async getActivePopups(actor) {
    const where = await appNotificationService.buildVisibilityWhere(actor);
    where.isRead = false;
    where[Op.or] = [
      { type: 'MEETING_TIME' },
      sequelize.literal("metadata->>'showPopup' = 'true'"),
    ];

    const rows = await PartnerNotification.findAll({
      where,
      order: [['createdAt', 'DESC']],
      limit: 3,
    });

    const now = new Date();
    const filtered = [];
    for (const row of rows) {
      const metadata = row.metadata || {};
      if (metadata.meetingId) {
        const participant = await PartnerMeetingParticipant.findOne({
          where: { meetingId: metadata.meetingId, userId: actor.id },
        });
        if (participant?.popupSnoozedUntil && new Date(participant.popupSnoozedUntil) > now) {
          continue;
        }
      }
      filtered.push(appNotificationService.formatNotification(row));
    }
    return filtered;
  }

  shouldTriggerStage(stageKey, meetingDateTime, now) {
    const config = REMINDER_STAGE_CONFIG[stageKey];
    if (!config) return false;

    if (stageKey === 'OVERDUE') {
      return now.getTime() >= meetingDateTime.getTime() + config.msAfter;
    }

    const triggerAt = meetingDateTime.getTime() - config.msBefore;
    const windowMs = 5 * 60 * 1000;
    return now.getTime() >= triggerAt && now.getTime() < triggerAt + windowMs;
  }

  async processDueReminders() {
    const now = new Date();
    const meetings = await PartnerMeeting.findAll({
      where: { status: 'UPCOMING' },
      include: MEETING_INCLUDE,
    });

    let sent = 0;
    for (const meeting of meetings) {
      const enabledStages = Array.isArray(meeting.reminderStages) && meeting.reminderStages.length
        ? meeting.reminderStages
        : DEFAULT_REMINDER_STAGES;
      const meetingDateTime = this.getMeetingDateTime(meeting);
      const recipients = await this.getRecipients(meeting);

      for (const stageKey of enabledStages) {
        if (!this.shouldTriggerStage(stageKey, meetingDateTime, now)) continue;

        for (const recipient of recipients) {
          const config = REMINDER_STAGE_CONFIG[stageKey];
          const eventType = stageKey === 'AT_TIME' ? 'MEETING_TIME' : 'MEETING_REMINDER';
          const title = stageKey === 'AT_TIME' ? 'Meeting Time' : 'Meeting Reminder';
          const message = stageKey === 'AT_TIME'
            ? `"${meeting.title}" is starting now.`
            : `"${meeting.title}" ${config.label} — ${meeting.meetingDate} at ${meeting.meetingTime}.`;

          // eslint-disable-next-line no-await-in-loop
          const row = await this.sendMeetingNotification({
            meeting,
            recipient,
            eventType,
            reminderStage: stageKey,
            title,
            message,
            createdBy: meeting.createdBy,
            showBanner: stageKey !== 'AT_TIME',
            showPopup: config.showPopup === true,
            priority: config.priority,
          });
          if (row) sent += 1;
        }
      }
    }

    return { sent };
  }

  formatMeetingRow(meeting) {
    const plain = meeting.get ? meeting.get({ plain: true }) : meeting;
    const participants = (plain.participants || [])
      .map((row) => row.user)
      .filter(Boolean);

    return {
      id: plain.id,
      uuid: plain.uuid,
      title: plain.title,
      date: plain.meetingDate,
      time: plain.meetingTime,
      meetingDate: plain.meetingDate,
      meetingTime: plain.meetingTime,
      customerName: plain.customer?.name || plain.title?.replace(/^Site Visit — /, '') || 'Customer',
      customerMobile: plain.customer?.mobile || '',
      customer: plain.customer || null,
      propertyTitle: plain.property?.propertyTitle || plain.ventureName || plain.location || 'General',
      property: plain.property || null,
      status: plain.status === 'UPCOMING' ? 'Scheduled' : plain.status === 'COMPLETED' ? 'Completed' : plain.status,
      rawStatus: plain.status,
      notes: plain.remarks,
      agenda: plain.agenda || plain.remarks,
      outcome: plain.outcome,
      outcomeNotes: plain.outcomeNotes,
      meetingType: plain.meetingType,
      location: plain.location,
      meetLink: plain.meetLink,
      assignee: plain.assignee || participants[0] || null,
      participants,
      sendEmail: plain.sendEmail,
      sendWhatsApp: plain.sendWhatsApp,
      notifyInApp: plain.notifyInApp,
      reminderStages: plain.reminderStages,
    };
  }
}

module.exports = new MeetingManagementService();
