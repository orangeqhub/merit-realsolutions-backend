'use strict';
const { Op, fn, col, literal } = require('sequelize');
const { Booking, Payment, CommissionLedger, PartnerLead, User, Property } = require('../models');
const startOfDay = (date = new Date()) => new Date(date.getFullYear(), date.getMonth(), date.getDate());
const startOfMonth = (date = new Date()) => new Date(date.getFullYear(), date.getMonth(), 1);
class SalesPerformanceDashboardService {
  async data(query = {}) {
    const from = query.from ? new Date(query.from) : startOfMonth(); const to = query.to ? new Date(query.to) : new Date();
    const bookingWhere = { createdAt: { [Op.between]: [from, to] }, isDeleted: false }; if (query.employeeId) bookingWhere.assigneeUserId = query.employeeId; if (query.status) bookingWhere.bookingStatus = query.status;
    const commissionWhere = { calculatedDate: { [Op.between]: [from, to] } }; if (query.employeeId) commissionWhere.employeeId = query.employeeId;
    const [todayLeads, todayBookings, monthlyBookings, revenue, commissions, statuses, leaderboard, leads, properties] = await Promise.all([
      PartnerLead.count({ where: { createdAt: { [Op.gte]: startOfDay() } } }), Booking.count({ where: { ...bookingWhere, createdAt: { [Op.gte]: startOfDay() } } }), Booking.count({ where: bookingWhere }),
      Payment.sum('amount', { where: { paymentStatus: 'POSTED', paidAt: { [Op.between]: [from, to] }, isDeleted: false } }), CommissionLedger.findAll({ where: commissionWhere, attributes: ['status', [fn('SUM', col('commissionAmount')), 'amount'], [fn('COUNT', col('id')), 'count']], group: ['status'], raw: true }),
      Booking.findAll({ where: bookingWhere, attributes: ['bookingStatus', [fn('COUNT', col('id')), 'count']], group: ['bookingStatus'], raw: true }),
      CommissionLedger.findAll({ where: commissionWhere, include: [{ model: User, as: 'employee', attributes: ['id', 'name', 'role', 'profilePhoto'] }], attributes: ['employeeId', [fn('SUM', col('commissionAmount')), 'commission'], [fn('COUNT', col('id')), 'bookings']], group: ['employeeId', 'employee.id'], order: [[literal('commission'), 'DESC']], limit: 10 }),
      PartnerLead.findAll({ where: { createdAt: { [Op.between]: [from, to] } }, attributes: ['status', [fn('COUNT', col('id')), 'count']], group: ['status'], raw: true }),
      Property.findAll({ attributes: ['status', [fn('COUNT', col('id')), 'count']], group: ['status'], raw: true }),
    ]);
    const byStatus = Object.fromEntries(commissions.map(r => [r.status, Number(r.amount || 0)])); const leadMap = Object.fromEntries(leads.map(r => [r.status, Number(r.count || 0)])); const funnelKeys = ['NEW','CONTACTED','INTERESTED','SITE_VISIT_SCHEDULED','NEGOTIATION','BOOKED']; const first = leadMap.NEW || 0;
    return { kpis: { todayLeads, todayBookings, monthlyBookings, revenueThisMonth: Number(revenue || 0), commissionGenerated: commissions.reduce((s,r)=>s+Number(r.amount||0),0), commissionPaid: byStatus.PAID || 0, outstandingCommission: ['PENDING','MANAGER_APPROVED','FINANCE_APPROVED','READY_FOR_PAYMENT','ON_HOLD'].reduce((s,k)=>s+(byStatus[k]||0),0), conversionRate: first ? Number(((leadMap.BOOKED || 0) * 100 / first).toFixed(1)) : 0 }, funnel: funnelKeys.map((key,index)=>({ label:key.replaceAll('_',' '), value:leadMap[key]||0, conversion:first?Number((((leadMap[key]||0)*100)/first).toFixed(1)):0, dropoff:index?Number((((leadMap[funnelKeys[index-1]]||0)-(leadMap[key]||0))*100/(leadMap[funnelKeys[index-1]]||1)).toFixed(1)):0 })), commission: commissions.map(r=>({label:r.status.replaceAll('_',' '),value:Number(r.amount||0)})), bookings: statuses.map(r=>({label:(r.bookingStatus||'PENDING').replaceAll('_',' '),value:Number(r.count)})), leaderboard: leaderboard.map((r,i)=>({rank:i+1,employee:r.employee,bookings:Number(r.get('bookings')),commission:Number(r.get('commission')),revenue:0})), inventory: properties.map(r=>({label:r.status,value:Number(r.count)})) };
  }
}
module.exports = new SalesPerformanceDashboardService();
