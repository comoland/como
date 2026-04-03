/**
 * Time utilities with timezone support
 *
 * Module: std:time
 * Usage: import { nowInZone, toZone, getOffset } from 'std:time'
 *
 * Uses IANA timezone names (e.g. "America/New_York", "Europe/London", "UTC").
 */

declare module 'std:time' {
    /**
     * Get current time as ISO 8601 string in the given IANA timezone.
     * @param zone - IANA timezone name (e.g. "America/New_York", "UTC")
     * @returns ISO 8601 formatted string
     */
    export function nowInZone(zone: string): string;

    /**
     * Convert a timestamp to ISO 8601 string in the given timezone.
     * @param timestamp - Unix milliseconds or ISO 8601 string
     * @param zone - IANA timezone name
     * @returns ISO 8601 formatted string
     */
    export function toZone(timestamp: number | string, zone: string): string;

    /**
     * Get current UTC offset in seconds for the given timezone.
     * @param zone - IANA timezone name
     * @returns Offset in seconds from UTC
     */
    export function getOffset(zone: string): number;

    /**
     * Convert a local day-of-week + time in a timezone to UTC.
     * Uses the current week in the given timezone as reference.
     * @param localDay - Day of week: 0=Sunday, 1=Monday, ..., 6=Saturday (matches Date.getDay())
     * @param localTime - Time string "HH:mm" or "HH:mm:ss"
     * @param timezone - IANA timezone name
     * @returns UTC day (0-6) and time "HH:mm:ss"
     */
    export function localToUTC(
        localDay: number,
        localTime: string,
        timezone: string
    ): { utcDay: number; utcTime: string };

    /**
     * Convert a UTC day-of-week + time to local day+time in a timezone.
     * Uses the current week in UTC as reference.
     * @param utcDay - Day of week in UTC: 0=Sunday, 1=Monday, ..., 6=Saturday
     * @param utcTime - UTC time string "HH:mm" or "HH:mm:ss"
     * @param timezone - IANA timezone name (target local timezone)
     * @returns Local day (0-6) and time
     */
    export function utcToLocal(
        utcDay: number,
        utcTime: string,
        timezone: string
    ): { localDay: number; localTime: string };
}
