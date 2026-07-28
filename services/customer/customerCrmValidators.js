'use strict';

/**
 * Customer CRM validators (notes, tags, preferences).
 */

const { Op } = require('sequelize');
const {
  CustomerNote,
  CustomerTag,
  CustomerPreference,
  CustomerCommunicationPreference,
} = require('../../models');
const {
  CUSTOMER_NOTE_TYPES,
  CUSTOMER_NOTE_VISIBILITY,
  CUSTOMER_COMMUNICATION_METHODS,
  DEFAULT_NOTE_TYPE,
  DEFAULT_NOTE_VISIBILITY,
} = require('../../constants/customerModule');
const {
  normalizeNoteType,
  normalizeNoteVisibility,
  normalizeCommunicationMethod,
} = require('../../utils/customerDomainHelpers');
const {
  crmValidationFailed,
  noteNotFound,
  CustomerNoteError,
  CustomerPreferenceError,
} = require('./customerCrmErrors');
const {
  DEFAULT_MAX_NOTE_BODY,
  toPlain,
} = require('./customerCrmPolicies');
const {
  loadCustomerOrThrow,
} = require('./customerLifecycleValidators');

function assertNotePayload(payload = {}, { partial = false } = {}) {
  const errors = [];

  let body = payload.body;
  if (!partial || payload.body !== undefined) {
    body = payload.body == null ? '' : String(payload.body).trim();
    if (!body) {
      errors.push({ field: 'body', message: 'body is required' });
    } else if (body.length > DEFAULT_MAX_NOTE_BODY) {
      errors.push({
        field: 'body',
        message: `body exceeds max length ${DEFAULT_MAX_NOTE_BODY}`,
      });
    }
  }

  let noteType = undefined;
  if (!partial || payload.noteType !== undefined) {
    noteType = normalizeNoteType(payload.noteType || DEFAULT_NOTE_TYPE);
    if (!CUSTOMER_NOTE_TYPES.includes(noteType)) {
      errors.push({
        field: 'noteType',
        message: `noteType must be one of: ${CUSTOMER_NOTE_TYPES.join(', ')}`,
      });
    }
  }

  let visibility = undefined;
  if (!partial || payload.visibility !== undefined) {
    visibility = normalizeNoteVisibility(payload.visibility || DEFAULT_NOTE_VISIBILITY);
    if (!CUSTOMER_NOTE_VISIBILITY.includes(visibility)) {
      errors.push({
        field: 'visibility',
        message: `visibility must be one of: ${CUSTOMER_NOTE_VISIBILITY.join(', ')}`,
      });
    }
  }

  if (errors.length) {
    throw new CustomerNoteError('Invalid note payload.', null, errors);
  }

  const result = {};
  if (body !== undefined && (!partial || payload.body !== undefined)) result.body = body;
  if (noteType !== undefined) result.noteType = noteType;
  if (visibility !== undefined) result.visibility = visibility;
  if (payload.title !== undefined) {
    result.title = payload.title == null ? null : String(payload.title).trim() || null;
  } else if (!partial) {
    result.title = null;
  }
  if (payload.isPinned !== undefined) {
    result.isPinned = Boolean(payload.isPinned);
  } else if (!partial) {
    result.isPinned = false;
  }
  if (payload.metadata !== undefined) {
    result.metadata = payload.metadata && typeof payload.metadata === 'object'
      ? payload.metadata
      : {};
  }
  return result;
}

function normalizeTagName(value) {
  if (value == null) return '';
  return String(value).trim().replace(/\s+/g, ' ');
}

function assertTagName(tagName) {
  const name = normalizeTagName(tagName);
  if (!name) {
    throw crmValidationFailed([{ field: 'tagName', message: 'tagName is required' }]);
  }
  if (name.length > 128) {
    throw crmValidationFailed([{ field: 'tagName', message: 'tagName exceeds 128 characters' }]);
  }
  return name;
}

function assertTagNames(tagNames = []) {
  if (!Array.isArray(tagNames)) {
    throw crmValidationFailed([{ field: 'tags', message: 'tags must be an array' }]);
  }
  const normalized = [];
  const seen = new Set();
  for (const item of tagNames) {
    const name = assertTagName(item);
    const key = name.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    normalized.push(name);
  }
  return normalized;
}

function assertPreferencePayload(payload = {}, { partial = true } = {}) {
  const errors = [];
  const result = {};

  if (!partial && payload == null) {
    throw new CustomerPreferenceError('Preference payload is required.');
  }

  if (payload.preferredLanguage !== undefined) {
    result.preferredLanguage = payload.preferredLanguage == null
      ? null
      : String(payload.preferredLanguage).trim() || null;
  }
  if (payload.preferredLocations !== undefined) {
    if (!Array.isArray(payload.preferredLocations)) {
      errors.push({ field: 'preferredLocations', message: 'preferredLocations must be an array' });
    } else {
      result.preferredLocations = payload.preferredLocations.map((v) => String(v).trim()).filter(Boolean);
    }
  }
  if (payload.budgetMin !== undefined) {
    const n = payload.budgetMin == null ? null : Number(payload.budgetMin);
    if (n != null && !Number.isFinite(n)) {
      errors.push({ field: 'budgetMin', message: 'budgetMin must be a number' });
    } else {
      result.budgetMin = n;
    }
  }
  if (payload.budgetMax !== undefined) {
    const n = payload.budgetMax == null ? null : Number(payload.budgetMax);
    if (n != null && !Number.isFinite(n)) {
      errors.push({ field: 'budgetMax', message: 'budgetMax must be a number' });
    } else {
      result.budgetMax = n;
    }
  }
  if (payload.preferredPropertyType !== undefined) {
    result.preferredPropertyType = payload.preferredPropertyType == null
      ? null
      : String(payload.preferredPropertyType).trim() || null;
  }
  if (payload.preferredPropertyTypes !== undefined) {
    // Accept array — store primary in preferredPropertyType + list in metadata/attributes via engine
    if (!Array.isArray(payload.preferredPropertyTypes)) {
      errors.push({
        field: 'preferredPropertyTypes',
        message: 'preferredPropertyTypes must be an array',
      });
    } else {
      result.preferredPropertyTypes = payload.preferredPropertyTypes
        .map((v) => String(v).trim())
        .filter(Boolean);
      if (result.preferredPropertyTypes.length && result.preferredPropertyType == null) {
        result.preferredPropertyType = result.preferredPropertyTypes[0];
      }
    }
  }
  if (payload.preferredPlotSizeMin !== undefined) {
    const n = payload.preferredPlotSizeMin == null ? null : Number(payload.preferredPlotSizeMin);
    if (n != null && !Number.isFinite(n)) {
      errors.push({ field: 'preferredPlotSizeMin', message: 'preferredPlotSizeMin must be a number' });
    } else {
      result.preferredPlotSizeMin = n;
    }
  }
  if (payload.preferredPlotSizeMax !== undefined) {
    const n = payload.preferredPlotSizeMax == null ? null : Number(payload.preferredPlotSizeMax);
    if (n != null && !Number.isFinite(n)) {
      errors.push({ field: 'preferredPlotSizeMax', message: 'preferredPlotSizeMax must be a number' });
    } else {
      result.preferredPlotSizeMax = n;
    }
  }
  if (payload.interestedVentureRefs !== undefined) {
    if (!Array.isArray(payload.interestedVentureRefs)) {
      errors.push({ field: 'interestedVentureRefs', message: 'must be an array' });
    } else {
      result.interestedVentureRefs = payload.interestedVentureRefs;
    }
  }
  if (payload.interestedLayoutRefs !== undefined) {
    if (!Array.isArray(payload.interestedLayoutRefs)) {
      errors.push({ field: 'interestedLayoutRefs', message: 'must be an array' });
    } else {
      result.interestedLayoutRefs = payload.interestedLayoutRefs;
    }
  }
  if (payload.notificationPreferences !== undefined) {
    if (payload.notificationPreferences != null
      && typeof payload.notificationPreferences !== 'object') {
      errors.push({
        field: 'notificationPreferences',
        message: 'notificationPreferences must be an object',
      });
    } else {
      result.notificationPreferences = payload.notificationPreferences || {};
    }
  }
  if (payload.metadata !== undefined) {
    result.metadata = payload.metadata && typeof payload.metadata === 'object'
      ? payload.metadata
      : {};
  }

  if (errors.length) {
    throw new CustomerPreferenceError('Invalid preference payload.', null, errors);
  }
  return result;
}

function assertCommunicationPreferencePayload(payload = {}) {
  const errors = [];
  const result = {};

  if (payload.preferredCommunicationMethod !== undefined) {
    if (payload.preferredCommunicationMethod == null || payload.preferredCommunicationMethod === '') {
      result.preferredCommunicationMethod = null;
    } else {
      const method = normalizeCommunicationMethod(payload.preferredCommunicationMethod);
      if (!CUSTOMER_COMMUNICATION_METHODS.includes(method)) {
        errors.push({
          field: 'preferredCommunicationMethod',
          message: `must be one of: ${CUSTOMER_COMMUNICATION_METHODS.join(', ')}`,
        });
      } else {
        result.preferredCommunicationMethod = method;
      }
    }
  }
  if (payload.preferredLanguage !== undefined) {
    result.preferredLanguage = payload.preferredLanguage == null
      ? null
      : String(payload.preferredLanguage).trim() || null;
  }
  if (payload.doNotContact !== undefined) {
    result.doNotContact = Boolean(payload.doNotContact);
  }
  if (payload.lastCallAt !== undefined) result.lastCallAt = payload.lastCallAt;
  if (payload.lastSmsAt !== undefined) result.lastSmsAt = payload.lastSmsAt;
  if (payload.lastEmailAt !== undefined) result.lastEmailAt = payload.lastEmailAt;
  if (payload.lastWhatsAppAt !== undefined) result.lastWhatsAppAt = payload.lastWhatsAppAt;
  if (payload.metadata !== undefined) {
    result.metadata = payload.metadata && typeof payload.metadata === 'object'
      ? payload.metadata
      : {};
  }

  if (errors.length) {
    throw new CustomerPreferenceError('Invalid communication preference payload.', null, errors);
  }
  return result;
}

async function loadNoteOrThrow(noteId, transaction) {
  const note = await CustomerNote.findByPk(Number(noteId), {
    transaction,
    paranoid: false,
  });
  if (!note) throw noteNotFound(noteId);
  return note;
}

async function loadActiveTags(customerId, transaction) {
  return CustomerTag.findAll({
    where: { customerId },
    transaction,
  });
}

async function findTagByName(customerId, tagName, transaction) {
  const name = normalizeTagName(tagName);
  return CustomerTag.findOne({
    where: {
      customerId,
      tagName: { [Op.iLike]: name },
    },
    transaction,
  });
}

async function loadPreference(customerId, transaction) {
  return CustomerPreference.findOne({
    where: { customerId },
    transaction,
  });
}

async function loadCommunicationPreference(customerId, transaction) {
  return CustomerCommunicationPreference.findOne({
    where: { customerId },
    transaction,
  });
}

module.exports = {
  assertNotePayload,
  normalizeTagName,
  assertTagName,
  assertTagNames,
  assertPreferencePayload,
  assertCommunicationPreferencePayload,
  loadNoteOrThrow,
  loadActiveTags,
  findTagByName,
  loadPreference,
  loadCommunicationPreference,
  loadCustomerOrThrow,
  toPlain,
};
