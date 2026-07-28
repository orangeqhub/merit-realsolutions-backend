'use strict';
class CommissionCalculationService { calculate(rule, saleAmount) { const sale=Number(saleAmount)||0; const rate=Number(rule.commissionValue); return { commissionRate:rate, commissionAmount: Number((rule.commissionType === 'PERCENTAGE' ? sale * rate / 100 : rate).toFixed(2)) }; } }
module.exports = new CommissionCalculationService();
