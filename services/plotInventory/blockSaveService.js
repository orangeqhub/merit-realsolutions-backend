'use strict';

function normalizePolygonPoints(points = []) {
  return points.map((point) => ({
    lat: Number(point.lat),
    lng: Number(point.lng),
  }));
}

class BlockSaveService {
  buildRecords({ layoutRef, blockLabels = [] }) {
    return blockLabels.map((label, index) => ({
      layoutRef,
      blockName: label.blockName,
      label: label.label || `Block ${label.blockName}`,
      latitude: label.latitude ?? null,
      longitude: label.longitude ?? null,
      sortOrder: index,
      metadata: {},
    }));
  }

  mapToClient(records = []) {
    return records.map((record) => {
      const plain = record.get ? record.get({ plain: true }) : record;
      return {
        id: plain.uuid,
        blockName: plain.blockName,
        label: plain.label,
        latitude: plain.latitude != null ? Number(plain.latitude) : null,
        longitude: plain.longitude != null ? Number(plain.longitude) : null,
      };
    });
  }
}

module.exports = new BlockSaveService();

module.exports.normalizePolygonPoints = normalizePolygonPoints;
