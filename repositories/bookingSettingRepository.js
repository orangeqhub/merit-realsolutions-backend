'use strict';
const { BookingSetting } = require('../models');

class BookingSettingRepository {
  async getSettings() {
    let settings = await BookingSetting.findOne({ order: [['id', 'ASC']] });
    if (!settings) {
      settings = await BookingSetting.create({
        bookingValidityDays: 15,
        gstPercent: 0,
        bookingAmountPercent: 10
      });
    }
    return settings;
  }

  async updateSettings(data) {
    const settings = await this.getSettings();
    await settings.update(data);
    return settings;
  }
}

module.exports = new BookingSettingRepository();
