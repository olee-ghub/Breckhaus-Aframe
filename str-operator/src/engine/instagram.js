import { addDays, formatWhen, weekday } from "./dates.js";

const BASE_TAGS = ["#SummitCounty", "#Colorado", "#Breckenridge", "#AFrame", "#BreckHaus"];

function covers(event, night) {
  return night >= event.starts_on && night <= event.ends_on;
}

function themeFor(night, events) {
  const event = events.find((item) => covers(item, night));
  if (event && /ullr/i.test(event.name)) {
    return {
      id: "ullr",
      title: "Ullr week at the house",
      tags: ["#UllrFest"],
      event,
      caption:
        "Ullr week, and the night is still open. Shoot the house you have: cedar, the tub, or the sauna, with Quandary if the ridge is clear. The parade and the bonfire are in town. Leave the shotski off the account. Draft only. You post it.",
    };
  }
  if (event) {
    return {
      id: "event",
      title: event.name,
      tags: ["#BreckEvents"],
      event,
      caption: `${event.name} is on the events calendar while this night is open. Shoot the house, not a borrowed crowd. Draft only. You post it.`,
    };
  }
  if (weekday(night) >= 1 && weekday(night) <= 4) {
    return {
      id: "remote_work",
      title: "Remote-work setup",
      tags: ["#RemoteWork"],
      event: null,
      caption:
        "A weekday gap. One frame of the long table or the loft, with the glass and Quandary behind the work. No rate in the caption. Draft only. You post it.",
    };
  }
  return {
    id: "snow_drought_alternatives",
    title: "Snow-drought alternatives",
    tags: ["#DarkSky"],
    event: null,
    caption:
      "If the ridge is bare, do not fake a storm. Shoot steam you actually have, the tub or the sauna, or the dark-sky deck if the sky is clear. A hot-spring day and northern lights are the other versions, and only if you go and the sky is actually doing it. Do not name a spring or a forecast that is not in front of you. Draft only. You post it.",
  };
}

export function postingSlot(night, events) {
  const event = events.find((item) => covers(item, night));
  if (event) {
    return {
      at: `${addDays(night, -1)}T17:00:00-07:00`,
      reason: `5:00 p.m. Mountain the evening before this open night. ${event.name} is on the events calendar (${event.source}). This is the tool's posting rule, not the event's start time.`,
    };
  }
  const day = weekday(night);
  if (day === 0 || day === 5 || day === 6) {
    return {
      at: `${addDays(night, -1)}T17:00:00-07:00`,
      reason: "Weekend gap. 5:00 p.m. Mountain the evening before the open night.",
    };
  }
  return {
    at: `${night}T08:00:00-07:00`,
    reason: "Weekday gap with no event on this date. 8:00 a.m. Mountain on the open date.",
  };
}

export function instagramDraft({ night, events }) {
  const theme = themeFor(night, events);
  const slot = postingSlot(night, events);
  const hashtags = [...BASE_TAGS, ...theme.tags].slice(0, 8);
  return {
    night,
    status: "draft",
    publish_allowed: false,
    theme_id: theme.id,
    theme: theme.title,
    caption: `${theme.caption}\n\nhttps://breckhausaframe.com\n${hashtags.join(" ")}`,
    hashtags,
    post_at: slot.at,
    post_at_label: formatWhen(slot.at),
    post_reason: slot.reason,
    event_name: theme.event?.name ?? null,
  };
}
