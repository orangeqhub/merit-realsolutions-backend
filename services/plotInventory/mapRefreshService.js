'use strict';

class MapRefreshService {
  buildRefreshPayload({ layoutId, ventureId, summary }) {
    return {
      refresh: {
        plotInventory: true,
        layoutWorkspace: Boolean(layoutId),
        statistics: true,
      },
      layoutId: layoutId || null,
      ventureId: ventureId || null,
      summary: summary || {},
    };
  }
}

module.exports = new MapRefreshService();
