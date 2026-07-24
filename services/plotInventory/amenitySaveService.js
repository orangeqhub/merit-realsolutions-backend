'use strict';

const { normalizePolygonPoints } = require('./blockSaveService');

class AmenitySaveService {
  buildRecords({ layoutRef, amenities = [] }) {
    return amenities.map((amenity) => ({
      layoutRef,
      name: amenity.name || amenity.label || amenity.type,
      amenityType: amenity.type || amenity.amenityType || 'amenity',
      polygonPoints: normalizePolygonPoints(amenity.polygonPoints || amenity.coordinates || []),
      style: amenity.style || {},
    }));
  }

  mapToClient(records = []) {
    return records.map((record) => {
      const plain = record.get ? record.get({ plain: true }) : record;
      return {
        id: plain.uuid,
        type: plain.amenityType,
        name: plain.name,
        label: plain.name,
        polygonPoints: plain.polygonPoints || [],
        coordinates: plain.polygonPoints || [],
        style: plain.style || {},
      };
    });
  }
}

module.exports = new AmenitySaveService();
