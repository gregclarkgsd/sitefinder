import React from 'react';
import {CalendarDays} from 'lucide-react';
import {emptyInbox,londonDay} from './projectInbox.js';
import './projectInbox.css';

const groups={all:'All projects',new:'New & no contact',contacted:'Contacted',queued:'In queue',review:'Needs review'};

export function ProjectInbox({filters,counts,onChange,reviewedAt,onReview,canReview}) {
  const change=patch=>onChange({...filters,...patch});
  const custom=filters.period==='custom';
  const today=londonDay(Date.now());
  return <section className="project-inbox" aria-label="Project register views">
    <div className="inbox-views" aria-label="Overlapping project views">
      {Object.entries(groups).map(([key,label])=><button key={key} aria-pressed={filters.view===key}
        onClick={()=>change({view:key})}>{label} <span>{counts[key].toLocaleString('en-GB')}</span></button>)}
    </div>
    <div className="inbox-range">
      <label><CalendarDays size={15}/> First seen
        <select value={filters.period} onChange={e=>change({period:e.target.value})}>
          <option value="">Any time</option><option value="yesterday">Yesterday</option>
          {reviewedAt>0&&<option value="review">Since last review</option>}
          <option value="7">Last 7 days</option><option value="30">Last 30 days</option>
          <option value="90">Last 90 days</option><option value="custom">Custom dates</option>
        </select>
      </label>
      {custom&&<>
        <label>From<input type="date" max={filters.until||today} value={filters.since} onChange={e=>change({since:e.target.value})}/></label>
        <label>To<input type="date" min={filters.since} max={today} value={filters.until} onChange={e=>change({until:e.target.value})}/></label>
        {filters.until&&filters.since>filters.until&&<span role="alert">End date must follow start date.</span>}
      </>}
      {filters.view==='new'&&<label><input type="checkbox" checked={filters.includeQueued}
        onChange={e=>change({includeQueued:e.target.checked})}/>Include unsent queue</label>}
      {(filters.period||filters.view!=='all')&&<button onClick={()=>onChange(emptyInbox)}>Reset view</button>}
      {filters.view==='all'&&!filters.period&&canReview&&
        <button title="Remember this point on this device only" onClick={onReview}>Mark reviewed</button>}
      <span>{filters.view==='new'?'After initial import · no contact logged in SiteFinder':
        reviewedAt&&filters.period!=='review'?'Last review on this device: '+new Date(reviewedAt).toLocaleDateString('en-GB',{timeZone:'Europe/London'}):'Newest first · SiteFinder history only'}</span>
    </div>
    {filters.period==='review'&&<p className="review-time">Reviewed through: {new Date(reviewedAt).toLocaleString('en-GB',{timeZone:'Europe/London'})} London time · this device</p>}
  </section>;
}
