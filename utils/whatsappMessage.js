'use strict';

function buildWhatsAppUrl(mobile, message) {
  const digits = String(mobile || '').replace(/\D/g, '');
  const normalized = digits.length === 10 ? `91${digits}` : digits;
  if (!normalized) return null;
  return `https://wa.me/${normalized}?text=${encodeURIComponent(message)}`;
}

function buildSiteVisitWhatsAppMessage({ customerName, salesName, propertyTitle, visitDate }) {
  const firstName = String(customerName || 'Customer').split(' ')[0];
  let formattedDate = 'the scheduled date';
  if (visitDate) {
    const parts = String(visitDate).split('-');
    if (parts.length === 3) {
      const monthNames = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
      formattedDate = `${Number(parts[2])} ${monthNames[Number(parts[1]) - 1]} ${parts[0]}`;
    } else {
      formattedDate = visitDate;
    }
  }
  const lines = [
    `Hello ${firstName},`,
    '',
    `This is ${salesName || 'your sales representative'} from Merit Real Solutions.`,
    '',
    `Regarding your site visit request for ${propertyTitle || 'the property'},`,
    'we would like to confirm your availability on',
    '',
    formattedDate,
    '',
    'Please let us know.',
  ];
  return lines.join('\n');
}

function buildMeetingWhatsAppMessage({
  customerName,
  salesName,
  meetingTitle,
  meetingDate,
  meetingTime,
  propertyTitle,
  location,
  agenda,
  meetLink,
}) {
  const firstName = String(customerName || 'there').split(' ')[0];
  let formattedDate = meetingDate || 'the scheduled date';
  if (meetingDate) {
    const parts = String(meetingDate).split('-');
    if (parts.length === 3) {
      const monthNames = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
      formattedDate = `${Number(parts[2])} ${monthNames[Number(parts[1]) - 1]} ${parts[0]}`;
    }
  }
  const lines = [
    `Hello ${firstName},`,
    '',
    `This is ${salesName || 'Merit Real Solutions'}.`,
    '',
    `Meeting: ${meetingTitle || 'Scheduled meeting'}`,
    `Date: ${formattedDate}`,
    meetingTime ? `Time: ${meetingTime}` : null,
    propertyTitle ? `Property: ${propertyTitle}` : null,
    location ? `Location: ${location}` : null,
    agenda ? `Agenda: ${agenda}` : null,
    meetLink ? `Join: ${meetLink}` : null,
    '',
    'Please confirm your availability.',
  ].filter(Boolean);
  return lines.join('\n');
}

module.exports = {
  buildWhatsAppUrl,
  buildSiteVisitWhatsAppMessage,
  buildMeetingWhatsAppMessage,
};
