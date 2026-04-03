import * as ops from 'std:time.go';

/**
 * Get current time as ISO 8601 string in the given IANA timezone.
 * @param {string} zone - IANA timezone name (e.g. "America/New_York", "UTC")
 * @returns {string} ISO 8601 formatted string
 */
export function nowInZone(zone) {
    if (typeof zone !== 'string' || zone === '') {
        throw new TypeError('zone must be a non-empty string');
    }
    return ops.op_nowInZone(zone);
}

/**
 * Convert a timestamp to ISO 8601 string in the given timezone.
 * @param {number|string} timestamp - Unix milliseconds or ISO 8601 string
 * @param {string} zone - IANA timezone name
 * @returns {string} ISO 8601 formatted string
 */
export function toZone(timestamp, zone) {
    if (typeof zone !== 'string' || zone === '') {
        throw new TypeError('zone must be a non-empty string');
    }
    return ops.op_toZone(timestamp, zone);
}

/**
 * Get current UTC offset in seconds for the given timezone.
 * @param {string} zone - IANA timezone name
 * @returns {number} Offset in seconds from UTC
 */
export function getOffset(zone) {
    if (typeof zone !== 'string' || zone === '') {
        throw new TypeError('zone must be a non-empty string');
    }
    return ops.op_getOffset(zone);
}

/**
 * Convert a local day-of-week + time in a timezone to UTC.
 * Uses the current week in the given timezone as reference.
 * @param {number} localDay - Day of week: 0=Sunday, 1=Monday, ..., 6=Saturday (matches Date.getDay())
 * @param {string} localTime - Time string "HH:mm" or "HH:mm:ss"
 * @param {string} timezone - IANA timezone name
 * @returns {{ utcDay: number, utcTime: string }} UTC day (0-6) and time "HH:mm:ss"
 */
export function localToUTC(localDay, localTime, timezone) {
    if (typeof localDay !== 'number' || localDay < 0 || localDay > 6) {
        throw new TypeError('localDay must be 0-6 (0=Sunday, 6=Saturday)');
    }
    if (typeof localTime !== 'string' || localTime === '') {
        throw new TypeError('localTime must be a non-empty string (HH:mm or HH:mm:ss)');
    }
    if (typeof timezone !== 'string' || timezone === '') {
        throw new TypeError('timezone must be a non-empty string');
    }
    return ops.op_localToUTC(localDay, localTime, timezone);
}

/**
 * Convert a UTC day-of-week + time to local day+time in a timezone.
 * Uses the current week in UTC as reference.
 * @param {number} utcDay - Day of week in UTC: 0=Sunday, 1=Monday, ..., 6=Saturday
 * @param {string} utcTime - UTC time string "HH:mm" or "HH:mm:ss"
 * @param {string} timezone - IANA timezone name (target local timezone)
 * @returns {{ localDay: number, localTime: string }} Local day (0-6) and time
 */
export function utcToLocal(utcDay, utcTime, timezone) {
    if (typeof utcDay !== 'number' || utcDay < 0 || utcDay > 6) {
        throw new TypeError('utcDay must be 0-6 (0=Sunday, 6=Saturday)');
    }
    if (typeof utcTime !== 'string' || utcTime === '') {
        throw new TypeError('utcTime must be a non-empty string (HH:mm or HH:mm:ss)');
    }
    if (typeof timezone !== 'string' || timezone === '') {
        throw new TypeError('timezone must be a non-empty string');
    }
    return ops.op_utcToLocal(utcDay, utcTime, timezone);
}
