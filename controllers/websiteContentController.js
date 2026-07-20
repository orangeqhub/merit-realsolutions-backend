'use strict';

const websiteContentService = require('../services/websiteContentService');

function handleError(error, res, next) {
  const map = {
    HIGHLIGHT_NOT_FOUND: [404, 'Company highlight not found.'],
    STATISTIC_NOT_FOUND: [404, 'Statistic not found.'],
    TESTIMONIAL_NOT_FOUND: [404, 'Testimonial not found.'],
  };
  if (map[error.message]) {
    const [status, message] = map[error.message];
    return res.status(status).json({ success: false, message, errors: [] });
  }
  return next(error);
}

class WebsiteContentController {
  async getAboutAdmin(req, res, next) {
    try {
      const baseUrl = `${req.protocol}://${req.get('host')}`;
      const data = await websiteContentService.getAboutAdmin(baseUrl);
      return res.json({ success: true, message: 'About content retrieved.', data });
    } catch (error) {
      return next(error);
    }
  }

  async updateAbout(req, res, next) {
    try {
      const data = await websiteContentService.updateAbout(req);
      return res.json({ success: true, message: 'About content updated.', data });
    } catch (error) {
      return next(error);
    }
  }

  async listHighlights(req, res, next) {
    try {
      const data = await websiteContentService.listHighlightsAdmin(req.query);
      return res.json({ success: true, message: 'Company highlights retrieved.', data });
    } catch (error) {
      return next(error);
    }
  }

  async createHighlight(req, res, next) {
    try {
      const data = await websiteContentService.createHighlight(req.body, req.user.id);
      return res.status(201).json({ success: true, message: 'Highlight created.', data });
    } catch (error) {
      return next(error);
    }
  }

  async updateHighlight(req, res, next) {
    try {
      const data = await websiteContentService.updateHighlight(req.params.id, req.body, req.user.id);
      return res.json({ success: true, message: 'Highlight updated.', data });
    } catch (error) {
      return handleError(error, res, next);
    }
  }

  async deleteHighlight(req, res, next) {
    try {
      const data = await websiteContentService.deleteHighlight(req.params.id);
      return res.json({ success: true, message: 'Highlight deleted.', data });
    } catch (error) {
      return handleError(error, res, next);
    }
  }

  async setHighlightStatus(req, res, next) {
    try {
      const data = await websiteContentService.setHighlightStatus(
        req.params.id,
        req.body.status,
        req.user.id
      );
      return res.json({ success: true, message: 'Highlight status updated.', data });
    } catch (error) {
      return handleError(error, res, next);
    }
  }

  async reorderHighlights(req, res, next) {
    try {
      const data = await websiteContentService.reorderHighlights(req.body.items || [], req.user.id);
      return res.json({ success: true, message: 'Highlights reordered.', data });
    } catch (error) {
      return next(error);
    }
  }

  async listStatistics(req, res, next) {
    try {
      const data = await websiteContentService.listStatisticsAdmin(req.query);
      return res.json({ success: true, message: 'Statistics retrieved.', data });
    } catch (error) {
      return next(error);
    }
  }

  async getStatistic(req, res, next) {
    try {
      const data = await websiteContentService.getStatisticById(req.params.id);
      return res.json({ success: true, message: 'Statistic retrieved.', data });
    } catch (error) {
      return handleError(error, res, next);
    }
  }

  async createStatistic(req, res, next) {
    try {
      const data = await websiteContentService.createStatistic(req.body, req.user.id);
      return res.status(201).json({ success: true, message: 'Statistic created.', data });
    } catch (error) {
      return next(error);
    }
  }

  async updateStatistic(req, res, next) {
    try {
      const data = await websiteContentService.updateStatistic(req.params.id, req.body, req.user.id);
      return res.json({ success: true, message: 'Statistic updated.', data });
    } catch (error) {
      return handleError(error, res, next);
    }
  }

  async deleteStatistic(req, res, next) {
    try {
      const data = await websiteContentService.deleteStatistic(req.params.id);
      return res.json({ success: true, message: 'Statistic deleted.', data });
    } catch (error) {
      return handleError(error, res, next);
    }
  }

  async setStatisticStatus(req, res, next) {
    try {
      const data = await websiteContentService.setStatisticStatus(
        req.params.id,
        req.body.status,
        req.user.id
      );
      return res.json({ success: true, message: 'Statistic status updated.', data });
    } catch (error) {
      return handleError(error, res, next);
    }
  }

  async listTestimonials(req, res, next) {
    try {
      const baseUrl = `${req.protocol}://${req.get('host')}`;
      const data = await websiteContentService.listTestimonialsAdmin(req.query, baseUrl);
      return res.json({ success: true, message: 'Testimonials retrieved.', data });
    } catch (error) {
      return next(error);
    }
  }

  async getTestimonial(req, res, next) {
    try {
      const baseUrl = `${req.protocol}://${req.get('host')}`;
      const data = await websiteContentService.getTestimonialById(req.params.id, baseUrl);
      return res.json({ success: true, message: 'Testimonial retrieved.', data });
    } catch (error) {
      return handleError(error, res, next);
    }
  }

  async createTestimonial(req, res, next) {
    try {
      const data = await websiteContentService.createTestimonial(req);
      return res.status(201).json({ success: true, message: 'Testimonial created.', data });
    } catch (error) {
      return next(error);
    }
  }

  async updateTestimonial(req, res, next) {
    try {
      const data = await websiteContentService.updateTestimonial(req.params.id, req);
      return res.json({ success: true, message: 'Testimonial updated.', data });
    } catch (error) {
      return handleError(error, res, next);
    }
  }

  async deleteTestimonial(req, res, next) {
    try {
      const data = await websiteContentService.deleteTestimonial(req.params.id);
      return res.json({ success: true, message: 'Testimonial deleted.', data });
    } catch (error) {
      return handleError(error, res, next);
    }
  }

  async setTestimonialStatus(req, res, next) {
    try {
      const baseUrl = `${req.protocol}://${req.get('host')}`;
      const data = await websiteContentService.setTestimonialStatus(
        req.params.id,
        req.body.status,
        req.user.id,
        baseUrl
      );
      return res.json({ success: true, message: 'Testimonial status updated.', data });
    } catch (error) {
      return handleError(error, res, next);
    }
  }

  async getPublicAbout(req, res, next) {
    try {
      const baseUrl = `${req.protocol}://${req.get('host')}`;
      const data = await websiteContentService.getPublicAbout(baseUrl);
      return res.json({ success: true, message: 'About content retrieved.', data });
    } catch (error) {
      return next(error);
    }
  }

  async getPublicHighlights(req, res, next) {
    try {
      const data = await websiteContentService.listPublicHighlights();
      return res.json({ success: true, message: 'Highlights retrieved.', data: { items: data } });
    } catch (error) {
      return next(error);
    }
  }

  async getPublicStatistics(req, res, next) {
    try {
      const data = await websiteContentService.listPublicStatistics();
      return res.json({ success: true, message: 'Statistics retrieved.', data: { items: data } });
    } catch (error) {
      return next(error);
    }
  }

  async getPublicTestimonials(req, res, next) {
    try {
      const baseUrl = `${req.protocol}://${req.get('host')}`;
      const data = await websiteContentService.listPublicTestimonials(baseUrl);
      return res.json({ success: true, message: 'Testimonials retrieved.', data: { items: data } });
    } catch (error) {
      return next(error);
    }
  }
}

module.exports = new WebsiteContentController();
