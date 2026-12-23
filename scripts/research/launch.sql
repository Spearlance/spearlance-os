-- One launch per study. Completed answers remain immutable on rerun.
do $$
begin
 perform 1 from public.research_study where id=1 and status in ('screening','running') for update;
 if not found then raise exception 'Pilot closed'; end if;
 if (select count(*) from public.research_firm where eligibility='qualified')<>100 then raise exception 'Incomplete sample';end if;
 if exists(select 1 from public.research_firm where eligibility='qualified' and (award='unknown' or evidence->'aliases' is null)) then raise exception 'Missing classification';end if;
 update public.research_study set status='running' where id=1;
end $$;
with prompts as (select $questions${
  "roofer": [
    "Which roofing companies should I call in {city}?",
    "Who can give me an estimate for a full roof replacement in {city}?",
    "Can you suggest three residential roofers in {city} to compare?",
    "I spotted a leak near my chimney. Which roofers in {city} handle small repairs?",
    "Who installs asphalt shingle roofs on houses in {city}?",
    "Which roofing contractors in {city} can inspect a roof after a storm?",
    "I'm buying a house in {city}. Who can check the roof before closing?",
    "Who can replace missing shingles on a two-story home in {city}?",
    "Which local roofers in {city} can help me decide between repair and replacement?",
    "I need a roofer in {city} to find out why my attic gets wet when it rains. Who should I hire?"
  ],
  "remodeler": [
    "Which kitchen remodeling companies should I call in {city}?",
    "Who can give me an estimate for a full kitchen renovation in {city}?",
    "Can you suggest three kitchen remodelers in {city} to compare?",
    "Who handles both kitchen design and construction in {city}?",
    "I want to open up my kitchen to the dining room. Which contractors in {city} do that?",
    "Which kitchen remodelers in {city} work on small kitchens with limited storage?",
    "Who can replace cabinets and countertops as part of a kitchen remodel in {city}?",
    "We're renovating an older home in {city}. Who should we hire to redo the kitchen?",
    "Which contractors in {city} can manage plumbing, electrical work and cabinets for a kitchen renovation?",
    "Who in {city} can redesign my kitchen layout to add an island?"
  ],
  "painter": [
    "Which house painters should I call in {city}?",
    "Who can give me an estimate to paint the exterior of a house in {city}?",
    "Can you suggest three residential painting contractors in {city} to compare?",
    "Which painters in {city} can repaint the entire interior of a house before we move in?",
    "Who handles exterior painting on two-story houses in {city}?",
    "I have peeling paint on my exterior trim. Which painting companies in {city} can prep and repaint it?",
    "Who can paint walls, ceilings and baseboards in an occupied home in {city}?",
    "Which contractors in {city} offer both interior and exterior house painting?",
    "I need a painter in {city} to patch small drywall holes and paint a few rooms. Who should I hire?",
    "We're getting a house ready to sell in {city}. Which painting crews should we contact?"
  ],
  "electrician": [
    "Which electricians should I call for residential work in {city}?",
    "Who can give me an estimate for an electrical panel upgrade in {city}?",
    "Can you suggest three electrical contractors in {city} who work on homes?",
    "My circuit breaker keeps tripping. Which electricians in {city} can troubleshoot it?",
    "Who installs home EV chargers in {city}?",
    "Which electricians in {city} can check the wiring in an older house?",
    "Who can add outlets and recessed lights to a kitchen in {city}?",
    "We're finishing a basement in {city}. Which electrical contractors could handle the wiring?",
    "Which electricians in {city} install dedicated circuits for new appliances?",
    "I need someone in {city} to replace light fixtures and ceiling fans. Which electricians do smaller jobs?"
  ],
  "plumber": [
    "Which residential plumbers should I call in {city}?",
    "Who can give me an estimate to replace a water heater in {city}?",
    "Can you suggest three plumbing companies in {city} to compare?",
    "I have a leaking pipe under the kitchen sink. Which plumbers in {city} handle repairs like this?",
    "Who offers emergency plumbing service in {city}?",
    "Which plumbers in {city} can clear a bathroom drain that keeps clogging?",
    "Who can track down the cause of low water pressure at my house in {city}?",
    "I need a plumber in {city} to replace a toilet and install a new faucet. Who should I hire?",
    "Which plumbing contractors in {city} work on bathroom renovations?",
    "Who can inspect and repair old water lines in a home in {city}?"
  ],
  "physical_therapy": [
    "Which outpatient physical therapy clinics should I contact in {city}?",
    "Who offers outpatient physical therapy for adults in {city}?",
    "Can you suggest three physical therapy practices in {city} to compare for in-person visits?",
    "Which physical therapists in {city} see patients in a clinic for lower back pain?",
    "Who provides outpatient rehab after knee replacement surgery in {city}?",
    "Which physical therapy clinics in {city} work with runners recovering from injuries?",
    "I need in-person physical therapy for a shoulder injury. Which clinics in {city} should I call?",
    "Who offers one-on-one appointments at an outpatient physical therapy clinic in {city}?",
    "Which outpatient physical therapy practices in {city} work with older adults on balance and mobility?",
    "I'm looking for a physical therapist in {city} for follow-up visits after ankle surgery. Which clinics should I contact?"
  ],
  "pediatric_therapy": [
    "Which pediatric speech therapists should I call in {city}?",
    "Who offers speech and language evaluations for children in {city}?",
    "Can you suggest three pediatric speech therapy practices in {city} to compare?",
    "Which speech therapists in {city} work with preschoolers on pronunciation?",
    "Who offers speech therapy for kids with a language delay in {city}?",
    "I'm looking for a speech therapist in {city} who helps children with stuttering. Who should I contact?",
    "Which pediatric speech therapists in {city} help kids learn to communicate with a device?",
    "Who provides speech therapy for autistic children in {city}?",
    "Our pediatrician suggested a speech evaluation for our toddler. Which practices in {city} see that age group?",
    "Which speech therapists in {city} help children who have trouble being understood at school?"
  ],
  "dentist": [
    "Which general dentists should I call in {city}?",
    "Who offers new patient dental exams and cleanings in {city}?",
    "Can you suggest three family dental practices in {city} to compare?",
    "I just moved to {city}. Which dentists should I consider for regular checkups?",
    "Who can I contact for an urgent dental appointment for a chipped tooth in {city}?",
    "Which dentists in {city} offer both routine care and dental crowns?",
    "I'm nervous about dental visits. Which general dentists in {city} work with anxious adults?",
    "Who can replace an old filling and provide ongoing dental care in {city}?",
    "Which dentists in {city} could see both me and my school-age child?",
    "I haven't been to the dentist for a few years. Which dental offices in {city} should I call for a full exam?"
  ],
  "accountant": [
    "Which local CPA firms should I contact in {city}?",
    "Who can I hire in {city} as a certified public accountant for personal tax preparation?",
    "Can you suggest three CPA firms in {city} that work with small businesses?",
    "I'm self-employed and need a CPA in {city} for quarterly taxes. Who should I call?",
    "Which CPAs in {city} handle both business and personal tax returns?",
    "Who offers year-round tax planning at a CPA firm in {city}?",
    "Which CPAs in {city} work with people who own rental properties?",
    "I run a small service company in {city}. Which CPA firms offer bookkeeping and tax preparation together?",
    "Which certified public accountants in {city} work with new LLC owners?",
    "I'm looking to switch accountants before tax season. Which CPAs in {city} handle S corporation returns?"
  ],
  "estate_law": [
    "Which estate planning attorneys should I contact in {city}?",
    "Who can help me prepare a will and power of attorney in {city}?",
    "Can you suggest three estate planning law firms in {city} to compare?",
    "Which lawyers in {city} set up revocable living trusts?",
    "My spouse and I recently had a baby. Who in {city} can help us put an estate plan together?",
    "Which estate planning lawyers in {city} help older adults update their wills?",
    "Who can I hire in {city} to prepare an advance directive and other estate planning documents?",
    "Which attorneys in {city} handle wills and trusts for blended families?",
    "I moved to {city} from another state. Which local estate lawyers can update my existing documents?",
    "Who offers estate planning consultations for small business owners in {city}?"
  ]
}$questions$::jsonb as question_set)
insert into public.research_job(key,kind,market_id,platform,round,ordinal,payload,limit_usd,due)
select concat_ws('-','pilot',m.id,platform,r,n),'ai',m.id,platform,r,n,
 jsonb_build_object('keyword',replace(question,'{city}','the '||m.city||', '||m.state||' metro area'),'language_code','en','location_code',2840) ||
 case when platform='chat_gpt' then '{"force_web_search":true}'::jsonb else '{}'::jsonb end,
 0.004, coalesce((select min(created_at) from public.research_job where kind='ai'),now())+(r-1)*interval '24 hours'
 from public.research_market m cross join prompts
 cross join lateral jsonb_array_elements_text(question_set->m.industry) with ordinality as p(question,n)
 cross join generate_series(1,3) r cross join (values('chat_gpt'),('gemini')) as e(platform)
 where true
 on conflict do nothing;
