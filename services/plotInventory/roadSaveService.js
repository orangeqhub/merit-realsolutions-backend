'use strict';

const { normalizePolygonPoints } = require('./blockSaveService');

class RoadSaveService {
  buildRecords({ layoutRef, roads = [] }) {
    return roads.map((road) => ({
      layoutRef,
      name: road.name || road.label || 'Road',
      roadType: road.roadType || road.type || 'internal',
      widthFeet: Number(road.widthFeet) || 0,
      label: road.label || road.name || null,
      polygonPoints: normalizePolygonPoints(road.polygonPoints || road.coordinates || []),
    }));
  }

  mapToClient(records = []) {
    return records.map((record) => {
      const plain = record.get ? record.get({ plain: true }) : record;
      return {
        id: plain.uuid,
        name: plain.name,
        roadType: plain.roadType,
        type: plain.roadType,
        widthFeet: Number(plain.widthFeet),
        label: plain.label,
        polygonPoints: plain.polygonPoints || [],
        coordinates: plain.polygonPoints || [],
      };
    });
  }
}

module.exports = new RoadSaveService();
