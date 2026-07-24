'use strict';

class LayoutSaveServiceHelper {
  buildConfigurationRecord({ layoutRef, layoutName, ventureRef, ventureName, configuration, userId }) {
    return {
      layoutRef,
      layoutName: layoutName || null,
      ventureRef: ventureRef || null,
      ventureName: ventureName || null,
      configuration: configuration || {},
      createdBy: userId,
      updatedBy: userId,
    };
  }
}

module.exports = new LayoutSaveServiceHelper();
