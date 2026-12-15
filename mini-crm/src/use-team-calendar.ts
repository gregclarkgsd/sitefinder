import { useEffect, useState } from "react";
import { callbackCalendar } from "../../src/attemptReview.js";

export function useTeamCalendar(zone?:string) {
  const [calendar,setCalendar]=useState(()=>callbackCalendar(zone));
  useEffect(()=>{
    if (!calendar) return;
    const update=()=>setCalendar(callbackCalendar(zone));
    const timer=window.setTimeout(update,Math.max(0,Date.parse(calendar.refresh_at)-Date.now()));
    document.addEventListener("visibilitychange",update);
    return ()=>{
      window.clearTimeout(timer);
      document.removeEventListener("visibilitychange",update);
    };
  },[calendar,zone]);
  return calendar;
}
