package std

import (
	"fmt"
	"time"

	"github.com/comoland/como/js"
)

// convertLocalToUTC converts a local day-of-week + time in a timezone to UTC.
// localDay: 0=Sunday, 1=Monday, ..., 6=Saturday (matches JS Date.getDay())
// localTime: "HH:mm" or "HH:mm:ss"
// Uses the current week in the given timezone as reference.
func convertLocalToUTC(localDay int, localTime string, timezone string) (utcDay int, utcTime string, err error) {
	loc, err := time.LoadLocation(timezone)
	if err != nil {
		return 0, "", err
	}
	now := time.Now().In(loc)
	daysBack := int(now.Weekday())
	startOfWeek := now.AddDate(0, 0, -daysBack)
	startOfWeek = time.Date(startOfWeek.Year(), startOfWeek.Month(), startOfWeek.Day(), 0, 0, 0, 0, loc)
	targetDate := startOfWeek.AddDate(0, 0, localDay)

	var hour, min, sec int
	if _, parseErr := fmt.Sscanf(localTime, "%d:%d:%d", &hour, &min, &sec); parseErr != nil {
		if _, parseErr := fmt.Sscanf(localTime, "%d:%d", &hour, &min); parseErr != nil {
			return 0, "", fmt.Errorf("invalid time format: %s (use HH:mm or HH:mm:ss)", localTime)
		}
	}
	localMoment := time.Date(targetDate.Year(), targetDate.Month(), targetDate.Day(), hour, min, sec, 0, loc)
	utcMoment := localMoment.UTC()
	utcDay = int(utcMoment.Weekday())
	if utcMoment.Second() == 0 {
		utcTime = fmt.Sprintf("%02d:%02d", utcMoment.Hour(), utcMoment.Minute())
	} else {
		utcTime = fmt.Sprintf("%02d:%02d:%02d", utcMoment.Hour(), utcMoment.Minute(), utcMoment.Second())
	}

	return utcDay, utcTime, nil
}

// convertUTCToLocal converts a UTC day-of-week + time to local day+time in a timezone.
// utcDay: 0=Sunday, 1=Monday, ..., 6=Saturday
// utcTime: "HH:mm" or "HH:mm:ss"
// Uses the current week in UTC as reference.
func convertUTCToLocal(utcDay int, utcTime string, timezone string) (localDay int, localTime string, err error) {
	loc, err := time.LoadLocation(timezone)
	if err != nil {
		return 0, "", err
	}
	now := time.Now().UTC()
	daysBack := int(now.Weekday())
	startOfWeek := now.AddDate(0, 0, -daysBack)
	startOfWeek = time.Date(startOfWeek.Year(), startOfWeek.Month(), startOfWeek.Day(), 0, 0, 0, 0, time.UTC)
	targetDate := startOfWeek.AddDate(0, 0, utcDay)

	var hour, min, sec int
	if _, parseErr := fmt.Sscanf(utcTime, "%d:%d:%d", &hour, &min, &sec); parseErr != nil {
		if _, parseErr := fmt.Sscanf(utcTime, "%d:%d", &hour, &min); parseErr != nil {
			return 0, "", fmt.Errorf("invalid time format: %s (use HH:mm or HH:mm:ss)", utcTime)
		}
	}
	utcMoment := time.Date(targetDate.Year(), targetDate.Month(), targetDate.Day(), hour, min, sec, 0, time.UTC)
	localMoment := utcMoment.In(loc)
	localDay = int(localMoment.Weekday())
	if localMoment.Second() == 0 {
		localTime = fmt.Sprintf("%02d:%02d", localMoment.Hour(), localMoment.Minute())
	} else {
		localTime = fmt.Sprintf("%02d:%02d:%02d", localMoment.Hour(), localMoment.Minute(), localMoment.Second())
	}
	return localDay, localTime, nil
}

func registerTime(ctx *js.Context) {
	mod := ctx.NewModule("std:time.go")

	mod.Export("op_nowInZone", func(args js.Arguments) interface{} {
		zone, ok := args.Get(0).(string)
		if !ok || zone == "" {
			return ctx.Throw("zone must be a non-empty string")
		}
		loc, err := time.LoadLocation(zone)
		if err != nil {
			return ctx.Throw(err.Error())
		}
		return time.Now().In(loc).Format(time.RFC3339)
	})

	mod.Export("op_toZone", func(args js.Arguments) interface{} {
		zone, ok := args.Get(1).(string)
		if !ok || zone == "" {
			return ctx.Throw("zone must be a non-empty string")
		}
		loc, err := time.LoadLocation(zone)
		if err != nil {
			return ctx.Throw(err.Error())
		}

		raw := args.Get(0)
		var t time.Time
		switch v := raw.(type) {
		case float64:
			t = time.UnixMilli(int64(v)).In(loc)
		case int64:
			t = time.UnixMilli(v).In(loc)
		case int:
			t = time.UnixMilli(int64(v)).In(loc)
		case string:
			parsed, err := time.Parse(time.RFC3339, v)
			if err != nil {
				parsed, err = time.Parse("2006-01-02T15:04:05.999Z07:00", v)
			}
			if err != nil {
				return ctx.Throw("invalid timestamp string: " + err.Error())
			}
			t = parsed.In(loc)
		default:
			return ctx.Throw("timestamp must be a number (Unix ms) or ISO 8601 string")
		}
		return t.Format(time.RFC3339)
	})

	mod.Export("op_getOffset", func(args js.Arguments) interface{} {
		zone, ok := args.Get(0).(string)
		if !ok || zone == "" {
			return ctx.Throw("zone must be a non-empty string")
		}
		loc, err := time.LoadLocation(zone)
		if err != nil {
			return ctx.Throw(err.Error())
		}
		_, offset := time.Now().In(loc).Zone()
		return offset
	})

	mod.Export("op_localToUTC", func(args js.Arguments) interface{} {
		var localDay int
		switch v := args.Get(0).(type) {
		case int64:
			localDay = int(v)
		case float64:
			localDay = int(v)
		case int:
			localDay = v
		default:
			return ctx.Throw("localDay must be a number (0=Sun, 1=Mon, ..., 6=Sat)")
		}
		if localDay < 0 || localDay > 6 {
			return ctx.Throw("localDay must be 0-6 (0=Sunday, 6=Saturday)")
		}
		localTime := args.GetString(1)
		if localTime == "" {
			return ctx.Throw("localTime must be a non-empty string (HH:mm or HH:mm:ss)")
		}
		timezone := args.GetString(2)
		if timezone == "" {
			return ctx.Throw("timezone must be a non-empty string")
		}
		utcDay, utcTime, err := convertLocalToUTC(localDay, localTime, timezone)
		if err != nil {
			return ctx.Throw(err.Error())
		}
		return map[string]any{
			"utcDay":  utcDay,
			"utcTime": utcTime,
		}
	})

	mod.Export("op_utcToLocal", func(args js.Arguments) interface{} {
		var utcDay int
		switch v := args.Get(0).(type) {
		case int64:
			utcDay = int(v)
		case float64:
			utcDay = int(v)
		case int:
			utcDay = v
		default:
			return ctx.Throw("utcDay must be a number (0=Sun, 1=Mon, ..., 6=Sat)")
		}
		if utcDay < 0 || utcDay > 6 {
			return ctx.Throw("utcDay must be 0-6 (0=Sunday, 6=Saturday)")
		}
		utcTime := args.GetString(1)
		if utcTime == "" {
			return ctx.Throw("utcTime must be a non-empty string (HH:mm or HH:mm:ss)")
		}
		timezone := args.GetString(2)
		if timezone == "" {
			return ctx.Throw("timezone must be a non-empty string")
		}
		localDay, localTime, err := convertUTCToLocal(utcDay, utcTime, timezone)
		if err != nil {
			return ctx.Throw(err.Error())
		}
		return map[string]any{
			"localDay":  localDay,
			"localTime": localTime,
		}
	})
}
