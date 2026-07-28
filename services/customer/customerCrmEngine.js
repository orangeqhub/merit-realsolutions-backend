'use strict';

/**
 * Customer CRM Engine — notes, tags, preferences, communication prefs.
 *
 * Does NOT write CustomerTimeline / CustomerStatusHistory (M5).
 * Does NOT manage relationships (customerRelationshipEngine).
 */

const {
  sequelize,
  Customer,
  CustomerNote,
  CustomerTag,
  CustomerPreference,
  CustomerCommunicationPreference,
} = require('../../models');
const { mergeMetadata } = require('../../utils/customerDomainHelpers');
const {
  CustomerCrmError,
  DuplicateTagError,
  CustomerNoteError,
  CustomerPreferenceError,
  noteArchived,
  tagNotFound,
} = require('./customerCrmErrors');
const {
  DEFAULT_MAX_TAGS,
  assertCrmCustomerWritable,
  assertTagLimit,
  assertPreferenceUpdatePolicy,
  assertCommunicationPreferencePolicy,
  assertNoteUpdatePolicy,
  toPlain,
} = require('./customerCrmPolicies');
const {
  assertNotePayload,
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
} = require('./customerCrmValidators');

const CALLER = 'customer.customerCrmEngine';

async function runInTransaction(externalTx, work) {
  if (externalTx) return work(externalTx);
  return sequelize.transaction(async (transaction) => work(transaction));
}

async function bumpCustomerVersion(customer, actorUserId, transaction, metaPatch = {}) {
  const plain = toPlain(customer);
  const nextVersion = Number(plain.version || 1) + 1;
  await customer.update({
    version: nextVersion,
    updatedBy: actorUserId,
    metadata: mergeMetadata(plain.metadata, {
      lastCrmAction: {
        at: new Date().toISOString(),
        source: CALLER,
        ...metaPatch,
      },
    }),
  }, { transaction });
  await customer.reload({ transaction });
  return customer;
}

function buildResult({ customer, entity = null, action, metadata = {} }) {
  return {
    action,
    customer: toPlain(customer),
    entity: entity ? toPlain(entity) : null,
    version: Number(toPlain(customer).version || 1),
    metadata: { source: CALLER, ...metadata },
  };
}

class CustomerCrmEngine {
  async addNote(customerIdOrNumber, payload = {}, {
    actorUserId = null,
    transaction: externalTx = null,
  } = {}) {
    const data = assertNotePayload(payload);

    return runInTransaction(externalTx, async (transaction) => {
      const customer = await loadCustomerOrThrow(customerIdOrNumber, transaction);
      assertCrmCustomerWritable(customer);

      const note = await CustomerNote.create({
        customerId: customer.id,
        title: data.title,
        body: data.body,
        noteType: data.noteType,
        visibility: data.visibility,
        isPinned: data.isPinned,
        version: 1,
        createdBy: actorUserId,
        updatedBy: actorUserId,
        metadata: mergeMetadata(data.metadata, { source: CALLER }),
        attributes: {},
      }, { transaction });

      await bumpCustomerVersion(customer, actorUserId, transaction, { action: 'NOTE_ADDED', noteId: note.id });
      await note.reload({ transaction });
      return buildResult({ customer, entity: note, action: 'NOTE_ADDED' });
    });
  }

  async updateNote(noteId, payload = {}, {
    actorUserId = null,
    transaction: externalTx = null,
  } = {}) {
    const data = assertNotePayload(payload, { partial: true });

    return runInTransaction(externalTx, async (transaction) => {
      const note = await loadNoteOrThrow(noteId, transaction);
      if (note.deletedAt) throw noteArchived(noteId);

      const customer = await loadCustomerOrThrow(note.customerId, transaction);
      assertNoteUpdatePolicy(customer, note);

      const nextVersion = Number(note.version || 1) + 1;
      await note.update({
        ...data,
        version: nextVersion,
        updatedBy: actorUserId,
        metadata: mergeMetadata(toPlain(note).metadata, {
          lastUpdatedSource: CALLER,
          ...(data.metadata || {}),
        }),
      }, { transaction });

      await bumpCustomerVersion(customer, actorUserId, transaction, { action: 'NOTE_UPDATED', noteId: note.id });
      await note.reload({ transaction });
      return buildResult({ customer, entity: note, action: 'NOTE_UPDATED' });
    });
  }

  async archiveNote(noteId, {
    actorUserId = null,
    reason = null,
    transaction: externalTx = null,
  } = {}) {
    return runInTransaction(externalTx, async (transaction) => {
      const note = await loadNoteOrThrow(noteId, transaction);
      if (note.deletedAt) throw noteArchived(noteId);

      const customer = await loadCustomerOrThrow(note.customerId, transaction);
      assertCrmCustomerWritable(customer, { allowArchived: true });

      await note.update({
        version: Number(note.version || 1) + 1,
        updatedBy: actorUserId,
        metadata: mergeMetadata(toPlain(note).metadata, {
          archivedAt: new Date().toISOString(),
          archivedBy: actorUserId,
          archiveReason: reason,
          source: CALLER,
        }),
      }, { transaction });
      await note.destroy({ transaction });

      await bumpCustomerVersion(customer, actorUserId, transaction, { action: 'NOTE_ARCHIVED', noteId });
      const archived = await CustomerNote.findByPk(noteId, { transaction, paranoid: false });
      return buildResult({ customer, entity: archived, action: 'NOTE_ARCHIVED' });
    });
  }

  async addTag(customerIdOrNumber, tagName, {
    color = null,
    description = null,
    actorUserId = null,
    maxTags = DEFAULT_MAX_TAGS,
    transaction: externalTx = null,
  } = {}) {
    const name = assertTagName(tagName);

    return runInTransaction(externalTx, async (transaction) => {
      const customer = await loadCustomerOrThrow(customerIdOrNumber, transaction);
      assertCrmCustomerWritable(customer);

      const existing = await findTagByName(customer.id, name, transaction);
      if (existing) throw new DuplicateTagError(name, customer.id);

      const tags = await loadActiveTags(customer.id, transaction);
      assertTagLimit(tags.length, { adding: 1, maxTags, customerId: customer.id });

      const tag = await CustomerTag.create({
        customerId: customer.id,
        tagName: name,
        color: color == null ? null : String(color).trim() || null,
        description: description == null ? null : String(description),
        version: 1,
        createdBy: actorUserId,
        updatedBy: actorUserId,
        metadata: { source: CALLER },
        attributes: {},
      }, { transaction });

      await bumpCustomerVersion(customer, actorUserId, transaction, { action: 'TAG_ADDED', tagName: name });
      await tag.reload({ transaction });
      return buildResult({ customer, entity: tag, action: 'TAG_ADDED' });
    });
  }

  async removeTag(customerIdOrNumber, tagName, {
    actorUserId = null,
    transaction: externalTx = null,
  } = {}) {
    const name = assertTagName(tagName);

    return runInTransaction(externalTx, async (transaction) => {
      const customer = await loadCustomerOrThrow(customerIdOrNumber, transaction);
      assertCrmCustomerWritable(customer);

      const tag = await findTagByName(customer.id, name, transaction);
      if (!tag) throw tagNotFound(name, customer.id);

      await tag.update({
        version: Number(tag.version || 1) + 1,
        updatedBy: actorUserId,
        metadata: mergeMetadata(toPlain(tag).metadata, {
          removedAt: new Date().toISOString(),
          removedBy: actorUserId,
          source: CALLER,
        }),
      }, { transaction });
      await tag.destroy({ transaction });

      await bumpCustomerVersion(customer, actorUserId, transaction, { action: 'TAG_REMOVED', tagName: name });
      return buildResult({ customer, entity: tag, action: 'TAG_REMOVED' });
    });
  }

  async replaceTags(customerIdOrNumber, tagNames = [], {
    actorUserId = null,
    maxTags = DEFAULT_MAX_TAGS,
    transaction: externalTx = null,
  } = {}) {
    const names = assertTagNames(tagNames);
    if (names.length > maxTags) {
      assertTagLimit(0, { adding: names.length, maxTags, customerId: null });
    }

    return runInTransaction(externalTx, async (transaction) => {
      const customer = await loadCustomerOrThrow(customerIdOrNumber, transaction);
      assertCrmCustomerWritable(customer);

      const existing = await loadActiveTags(customer.id, transaction);
      for (const tag of existing) {
        await tag.destroy({ transaction });
      }

      const created = [];
      for (const name of names) {
        // eslint-disable-next-line no-await-in-loop
        const tag = await CustomerTag.create({
          customerId: customer.id,
          tagName: name,
          version: 1,
          createdBy: actorUserId,
          updatedBy: actorUserId,
          metadata: { source: CALLER, replaced: true },
          attributes: {},
        }, { transaction });
        created.push(tag);
      }

      await bumpCustomerVersion(customer, actorUserId, transaction, {
        action: 'TAGS_REPLACED',
        count: created.length,
      });

      return {
        action: 'TAGS_REPLACED',
        customer: toPlain(customer),
        entities: created.map(toPlain),
        version: Number(toPlain(customer).version || 1),
        metadata: { source: CALLER },
      };
    });
  }

  async updatePreferences(customerIdOrNumber, payload = {}, {
    actorUserId = null,
    transaction: externalTx = null,
  } = {}) {
    const data = assertPreferencePayload(payload, { partial: true });

    return runInTransaction(externalTx, async (transaction) => {
      const customer = await loadCustomerOrThrow(customerIdOrNumber, transaction);
      assertPreferenceUpdatePolicy(customer, { ...toPlain(await loadPreference(customer.id, transaction)), ...data });

      let prefs = await loadPreference(customer.id, transaction);
      const propertyTypes = data.preferredPropertyTypes;
      delete data.preferredPropertyTypes;

      const attrPatch = {};
      if (propertyTypes) {
        attrPatch.preferredPropertyTypes = propertyTypes;
      }

      if (!prefs) {
        prefs = await CustomerPreference.create({
          customerId: customer.id,
          preferredLanguage: data.preferredLanguage ?? null,
          preferredLocations: data.preferredLocations ?? [],
          budgetMin: data.budgetMin ?? null,
          budgetMax: data.budgetMax ?? null,
          preferredPropertyType: data.preferredPropertyType ?? null,
          preferredPlotSizeMin: data.preferredPlotSizeMin ?? null,
          preferredPlotSizeMax: data.preferredPlotSizeMax ?? null,
          interestedVentureRefs: data.interestedVentureRefs ?? [],
          interestedLayoutRefs: data.interestedLayoutRefs ?? [],
          notificationPreferences: data.notificationPreferences ?? {},
          version: 1,
          createdBy: actorUserId,
          updatedBy: actorUserId,
          metadata: mergeMetadata(data.metadata, { source: CALLER }),
          attributes: attrPatch,
        }, { transaction });
      } else {
        const plain = toPlain(prefs);
        await prefs.update({
          ...data,
          version: Number(plain.version || 1) + 1,
          updatedBy: actorUserId,
          metadata: mergeMetadata(plain.metadata, {
            source: CALLER,
            ...(data.metadata || {}),
          }),
          attributes: mergeMetadata(plain.attributes, attrPatch),
        }, { transaction });
      }

      // Preferred language convenience: also mirror onto communication prefs if language set
      if (data.preferredLanguage !== undefined) {
        let comm = await loadCommunicationPreference(customer.id, transaction);
        if (!comm) {
          comm = await CustomerCommunicationPreference.create({
            customerId: customer.id,
            preferredLanguage: data.preferredLanguage,
            doNotContact: false,
            version: 1,
            createdBy: actorUserId,
            updatedBy: actorUserId,
            metadata: { source: CALLER, mirroredFrom: 'preferences' },
            attributes: {},
          }, { transaction });
        } else if (comm.preferredLanguage !== data.preferredLanguage) {
          await comm.update({
            preferredLanguage: data.preferredLanguage,
            version: Number(comm.version || 1) + 1,
            updatedBy: actorUserId,
          }, { transaction });
        }
      }

      await bumpCustomerVersion(customer, actorUserId, transaction, { action: 'PREFERENCES_UPDATED' });
      await prefs.reload({ transaction });
      return buildResult({ customer, entity: prefs, action: 'PREFERENCES_UPDATED' });
    });
  }

  async updateCommunicationPreferences(customerIdOrNumber, payload = {}, {
    actorUserId = null,
    transaction: externalTx = null,
  } = {}) {
    const data = assertCommunicationPreferencePayload(payload);

    return runInTransaction(externalTx, async (transaction) => {
      const customer = await loadCustomerOrThrow(customerIdOrNumber, transaction);
      assertCommunicationPreferencePolicy(customer, data);

      let comm = await loadCommunicationPreference(customer.id, transaction);
      if (!comm) {
        comm = await CustomerCommunicationPreference.create({
          customerId: customer.id,
          preferredCommunicationMethod: data.preferredCommunicationMethod ?? null,
          preferredLanguage: data.preferredLanguage ?? null,
          doNotContact: data.doNotContact ?? false,
          lastCallAt: data.lastCallAt ?? null,
          lastSmsAt: data.lastSmsAt ?? null,
          lastEmailAt: data.lastEmailAt ?? null,
          lastWhatsAppAt: data.lastWhatsAppAt ?? null,
          version: 1,
          createdBy: actorUserId,
          updatedBy: actorUserId,
          metadata: mergeMetadata(data.metadata, { source: CALLER }),
          attributes: {},
        }, { transaction });
      } else {
        const plain = toPlain(comm);
        await comm.update({
          ...data,
          version: Number(plain.version || 1) + 1,
          updatedBy: actorUserId,
          metadata: mergeMetadata(plain.metadata, {
            source: CALLER,
            ...(data.metadata || {}),
          }),
        }, { transaction });
      }

      await bumpCustomerVersion(customer, actorUserId, transaction, {
        action: 'COMMUNICATION_PREFERENCES_UPDATED',
      });
      await comm.reload({ transaction });
      return buildResult({ customer, entity: comm, action: 'COMMUNICATION_PREFERENCES_UPDATED' });
    });
  }

  async updatePreferredLocations(customerIdOrNumber, locations = [], options = {}) {
    return this.updatePreferences(customerIdOrNumber, {
      preferredLocations: locations,
    }, options);
  }

  async updatePreferredPropertyTypes(customerIdOrNumber, propertyTypes = [], options = {}) {
    return this.updatePreferences(customerIdOrNumber, {
      preferredPropertyTypes: propertyTypes,
    }, options);
  }

  async updateBudgetRange(customerIdOrNumber, budgetMin, budgetMax, options = {}) {
    return this.updatePreferences(customerIdOrNumber, {
      budgetMin,
      budgetMax,
    }, options);
  }

  async updatePreferredLanguage(customerIdOrNumber, preferredLanguage, options = {}) {
    const result = await this.updatePreferences(customerIdOrNumber, {
      preferredLanguage,
    }, options);
    await this.updateCommunicationPreferences(customerIdOrNumber, {
      preferredLanguage,
    }, options);
    return result;
  }
}

module.exports = new CustomerCrmEngine();
module.exports.CustomerCrmEngine = CustomerCrmEngine;
module.exports.CustomerCrmError = CustomerCrmError;
module.exports.DuplicateTagError = DuplicateTagError;
module.exports.CustomerNoteError = CustomerNoteError;
module.exports.CustomerPreferenceError = CustomerPreferenceError;
