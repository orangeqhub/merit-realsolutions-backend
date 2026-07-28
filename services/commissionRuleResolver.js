'use strict';
const { Op } = require('sequelize');
const { CommissionRule, User } = require('../models');
class CommissionRuleResolver {
  async resolveForEmployee(employeeId, date, transaction) { return CommissionRule.findOne({ where:{ employeeId, status:'ACTIVE', effectiveFrom:{[Op.lte]:date}, [Op.or]:[{effectiveTo:null},{effectiveTo:{[Op.gte]:date}}] }, order:[['priority','ASC'],['id','ASC']], transaction }); }
  async resolveParticipants(booking, transaction) { const people=[]; let employeeId=booking.assigneeUserId; const visited=new Set(); while (employeeId && !visited.has(employeeId)) { visited.add(employeeId); const employee=await User.findByPk(employeeId,{transaction}); if (!employee) break; const rule=await this.resolveForEmployee(employee.id, booking.completedAt || new Date(), transaction); if (rule) people.push({employee,rule}); employeeId=employee.managerId; } return people; }
}
module.exports = new CommissionRuleResolver();
