'use strict';

/**
 * Allocation policies — FIFO / manual / outstanding (no persistence).
 */

const { roundMoney, normalizeAllocationType } = require('../../utils/paymentDomainHelpers');
const { allocationInvalid } = require('./receiptErrors');

function installmentOutstanding(installment) {
  const plain = typeof installment?.get === 'function'
    ? installment.get({ plain: true })
    : (installment || {});
  if (plain.outstandingAmount != null) return roundMoney(plain.outstandingAmount);
  const expected = roundMoney(plain.expectedAmount ?? 0);
  const allocated = roundMoney(plain.allocatedAmount ?? 0);
  return roundMoney(Math.max(0, expected - allocated));
}

function deriveInstallmentStatus(expectedAmount, allocatedAmount) {
  const expected = roundMoney(expectedAmount);
  const allocated = roundMoney(allocatedAmount);
  if (allocated <= 0) return 'PENDING';
  if (allocated + 0.0001 >= expected) return 'PAID';
  return 'PARTIAL';
}

/**
 * Build equal (or residual) installment amounts for a schedule plan.
 * Supports ADVANCE + INSTALLMENT + optional FINAL.
 */
function buildSchedulePlan({
  totalAmount,
  advanceAmount = 0,
  installmentCount = 0,
  includeFinal = false,
  startDate = null,
  intervalDays = 30,
  customLines = null,
} = {}) {
  const total = roundMoney(totalAmount);
  if (!(total > 0)) {
    throw allocationInvalid('totalAmount must be greater than 0');
  }

  if (Array.isArray(customLines) && customLines.length) {
    const lines = customLines.map((line, index) => {
      const expected = roundMoney(line.expectedAmount ?? line.amount ?? 0);
      if (!(expected > 0)) {
        throw allocationInvalid(`custom line ${index + 1} amount must be > 0`);
      }
      return {
        installmentNumber: line.installmentNumber || index + 1,
        dueDate: line.dueDate || null,
        expectedAmount: expected,
        allocationType: normalizeAllocationType(line.allocationType || 'INSTALLMENT'),
      };
    });
    const sum = roundMoney(lines.reduce((acc, row) => acc + row.expectedAmount, 0));
    if (Math.abs(sum - total) > 0.01) {
      throw allocationInvalid('custom lines must sum to totalAmount', { sum, total });
    }
    return lines;
  }

  const advance = roundMoney(Math.max(0, advanceAmount));
  if (advance > total) {
    throw allocationInvalid('advanceAmount cannot exceed totalAmount');
  }

  const count = Math.max(0, Number(installmentCount) || 0);
  const lines = [];
  let number = 1;
  const baseDate = startDate ? new Date(startDate) : new Date();

  function addDays(date, days) {
    const d = new Date(date);
    d.setDate(d.getDate() + days);
    return d.toISOString().slice(0, 10);
  }

  if (advance > 0) {
    lines.push({
      installmentNumber: number++,
      dueDate: addDays(baseDate, 0),
      expectedAmount: advance,
      allocationType: 'ADVANCE',
    });
  }

  const remaining = roundMoney(total - advance);
  const bucketCount = count + (includeFinal ? 1 : 0);

  if (remaining > 0 && bucketCount === 0) {
    lines.push({
      installmentNumber: number++,
      dueDate: addDays(baseDate, intervalDays),
      expectedAmount: remaining,
      allocationType: 'FINAL',
    });
  } else if (remaining > 0) {
    const installmentBuckets = includeFinal ? count : bucketCount;
    const finalIncluded = includeFinal && count >= 0;
    const splitCount = finalIncluded ? Math.max(count, 0) + 1 : Math.max(installmentBuckets, 1);
    const base = roundMoney(Math.floor((remaining / splitCount) * 100) / 100);
    let assigned = 0;

    for (let i = 0; i < splitCount; i += 1) {
      const isLast = i === splitCount - 1;
      const amount = isLast ? roundMoney(remaining - assigned) : base;
      assigned = roundMoney(assigned + amount);
      const isFinalLine = includeFinal && isLast;
      lines.push({
        installmentNumber: number++,
        dueDate: addDays(baseDate, intervalDays * (i + 1)),
        expectedAmount: amount,
        allocationType: isFinalLine ? 'FINAL' : 'INSTALLMENT',
      });
    }
  }

  return lines;
}

/**
 * FIFO plan: consume payment amount against open installments in order.
 * Returns [{ installment, amount }] and unallocated remainder.
 */
function planFifoAllocation(installments, paymentAmount) {
  let remaining = roundMoney(paymentAmount);
  if (!(remaining > 0)) {
    throw allocationInvalid('payment amount must be greater than 0');
  }

  const ordered = [...installments].sort((a, b) => {
    const an = Number(a.installmentNumber || 0);
    const bn = Number(b.installmentNumber || 0);
    if (an !== bn) return an - bn;
    const ad = a.dueDate ? String(a.dueDate) : '';
    const bd = b.dueDate ? String(b.dueDate) : '';
    return ad.localeCompare(bd);
  });

  const allocations = [];
  for (const installment of ordered) {
    if (remaining <= 0) break;
    const open = installmentOutstanding(installment);
    if (open <= 0) continue;
    const take = roundMoney(Math.min(open, remaining));
    if (take <= 0) continue;
    allocations.push({ installment, amount: take, allocationType: 'FIFO' });
    remaining = roundMoney(remaining - take);
  }

  return {
    allocations,
    unallocatedAmount: remaining,
  };
}

/**
 * Manual plan from explicit lines: [{ installmentId, amount, allocationType? }]
 */
function planManualAllocation(installments, lines = [], paymentAmount) {
  const remainingCap = roundMoney(paymentAmount);
  if (!(remainingCap > 0)) {
    throw allocationInvalid('payment amount must be greater than 0');
  }
  if (!Array.isArray(lines) || !lines.length) {
    throw allocationInvalid('manual allocation lines are required');
  }

  const byId = new Map(installments.map((row) => [Number(row.id), row]));
  const allocations = [];
  let used = 0;

  for (const line of lines) {
    const installmentId = Number(line.installmentId);
    const amount = roundMoney(line.amount ?? line.allocatedAmount ?? 0);
    if (!(amount > 0)) {
      throw allocationInvalid('manual line amount must be greater than 0', { installmentId });
    }
    const installment = byId.get(installmentId);
    if (!installment) {
      throw allocationInvalid('installment not in schedule', { installmentId });
    }
    const open = installmentOutstanding(installment);
    if (amount > open + 0.001) {
      throw allocationInvalid('manual amount exceeds installment outstanding', {
        installmentId,
        amount,
        outstanding: open,
      });
    }
    used = roundMoney(used + amount);
    if (used > remainingCap + 0.001) {
      throw allocationInvalid('manual allocations exceed payment amount', {
        used,
        paymentAmount: remainingCap,
      });
    }
    allocations.push({
      installment,
      amount,
      allocationType: normalizeAllocationType(line.allocationType || 'MANUAL'),
    });
  }

  return {
    allocations,
    unallocatedAmount: roundMoney(Math.max(0, remainingCap - used)),
  };
}

function sumPostedAllocations(allocations = []) {
  return roundMoney(
    (allocations || []).reduce((acc, row) => acc + Number(row.allocatedAmount || 0), 0)
  );
}

function calculateScheduleOutstanding(expectedTotal, postedAllocatedTotal) {
  return roundMoney(Math.max(0, roundMoney(expectedTotal) - roundMoney(postedAllocatedTotal)));
}

module.exports = {
  installmentOutstanding,
  deriveInstallmentStatus,
  buildSchedulePlan,
  planFifoAllocation,
  planManualAllocation,
  sumPostedAllocations,
  calculateScheduleOutstanding,
};
