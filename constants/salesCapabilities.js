'use strict';

const { ROLES } = require('./hierarchy');

const SALES_NAV = {
  DASHBOARD: 'dashboard',
  PROPERTIES: 'properties',
  VENTURES: 'ventures',
  TEAM: 'team',
  EXECUTIVES: 'executives',
  CUSTOMERS: 'customers',
  LEADS: 'leads',
  MEETINGS: 'meetings',
  FOLLOW_UPS: 'followUps',
  BOOKINGS: 'bookings',
  RESERVATIONS: 'reservations',
  PAYMENTS: 'payments',
  REPORTS: 'reports',
  REVENUE: 'revenue',
  FINANCE: 'finance',
  NOTIFICATIONS: 'notifications',
  PROFILE: 'profile',
};

const TEAM_VIEWS = {
  coordinators: {
    key: 'coordinators',
    label: 'Coordinators',
    path: '/sales/team',
    roles: [ROLES.AREA_BUSINESS_COORDINATOR],
  },
  executives: {
    key: 'executives',
    label: 'Executives',
    path: '/sales/executives',
    roles: [ROLES.AREA_BUSINESS_EXECUTIVE],
  },
};

const SALES_ROLE_CAPABILITIES = {
  [ROLES.AREA_BUSINESS_PARTNER]: {
    nav: [
      SALES_NAV.DASHBOARD,
      SALES_NAV.PROPERTIES,
      SALES_NAV.VENTURES,
      SALES_NAV.TEAM,
      SALES_NAV.EXECUTIVES,
      SALES_NAV.CUSTOMERS,
      SALES_NAV.LEADS,
      SALES_NAV.MEETINGS,
      SALES_NAV.FOLLOW_UPS,
      SALES_NAV.BOOKINGS,
      SALES_NAV.RESERVATIONS,
      SALES_NAV.PAYMENTS,
      SALES_NAV.REPORTS,
      SALES_NAV.REVENUE,
      SALES_NAV.FINANCE,
      SALES_NAV.NOTIFICATIONS,
      SALES_NAV.PROFILE,
    ],
    teamViews: [TEAM_VIEWS.coordinators, TEAM_VIEWS.executives],
    permissions: {
      viewRevenue: true,
      viewVentures: true,
      manageTeam: true,
      assignProperties: false,
      assignCustomers: true,
      createEnquiries: true,
      createMeetings: true,
      viewCommissions: true,
      manageSiteVisits: true,
      manageReservations: true,
      managePlotBookings: true,
      viewReports: true,
    },
  },
  [ROLES.AREA_BUSINESS_COORDINATOR]: {
    nav: [
      SALES_NAV.DASHBOARD,
      SALES_NAV.PROPERTIES,
      SALES_NAV.VENTURES,
      SALES_NAV.EXECUTIVES,
      SALES_NAV.CUSTOMERS,
      SALES_NAV.LEADS,
      SALES_NAV.MEETINGS,
      SALES_NAV.FOLLOW_UPS,
      SALES_NAV.BOOKINGS,
      SALES_NAV.RESERVATIONS,
      SALES_NAV.PAYMENTS,
      SALES_NAV.REPORTS,
      SALES_NAV.FINANCE,
      SALES_NAV.NOTIFICATIONS,
      SALES_NAV.PROFILE,
    ],
    teamViews: [TEAM_VIEWS.executives],
    permissions: {
      viewRevenue: false,
      viewVentures: true,
      manageTeam: true,
      assignProperties: false,
      assignCustomers: true,
      createEnquiries: true,
      createMeetings: true,
      viewCommissions: true,
      manageSiteVisits: true,
      manageReservations: true,
      managePlotBookings: true,
      viewReports: true,
    },
  },
  [ROLES.AREA_BUSINESS_EXECUTIVE]: {
    nav: [
      SALES_NAV.DASHBOARD,
      SALES_NAV.PROPERTIES,
      SALES_NAV.CUSTOMERS,
      SALES_NAV.LEADS,
      SALES_NAV.MEETINGS,
      SALES_NAV.FOLLOW_UPS,
      SALES_NAV.BOOKINGS,
      SALES_NAV.RESERVATIONS,
      SALES_NAV.PAYMENTS,
      SALES_NAV.REPORTS,
      SALES_NAV.FINANCE,
      SALES_NAV.NOTIFICATIONS,
      SALES_NAV.PROFILE,
    ],
    teamViews: [],
    permissions: {
      viewRevenue: false,
      viewVentures: false,
      manageTeam: false,
      assignProperties: false,
      assignCustomers: true,
      createEnquiries: true,
      createMeetings: true,
      viewCommissions: true,
      manageSiteVisits: true,
      manageReservations: true,
      managePlotBookings: true,
      viewReports: true,
    },
  },
};

function getSalesCapabilities(role) {
  const config = SALES_ROLE_CAPABILITIES[role] || SALES_ROLE_CAPABILITIES[ROLES.AREA_BUSINESS_EXECUTIVE];
  return {
    role,
    nav: [...config.nav],
    teamViews: config.teamViews.map((view) => ({ ...view, roles: [...view.roles] })),
    permissions: { ...config.permissions },
  };
}

function resolveTeamView(role, teamViewKey) {
  const capabilities = getSalesCapabilities(role);
  if (!teamViewKey) return null;
  return capabilities.teamViews.find((view) => view.key === teamViewKey) || null;
}

function canAccessNavItem(role, navKey) {
  return getSalesCapabilities(role).nav.includes(navKey);
}

function canManageSiteVisits(role) {
  if (role === ROLES.ADMIN) return true;
  return Boolean(getSalesCapabilities(role)?.permissions?.manageSiteVisits);
}

module.exports = {
  SALES_NAV,
  TEAM_VIEWS,
  SALES_ROLE_CAPABILITIES,
  getSalesCapabilities,
  resolveTeamView,
  canAccessNavItem,
  canManageSiteVisits,
};
