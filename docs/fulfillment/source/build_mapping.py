import csv, re, sys
SRC, OUT = sys.argv[1], sys.argv[2]
def snake(s):
    return re.sub(r'[^a-z0-9]+','_',s.lower()).strip('_')
TYPE={'short_text':'text','text':'text','url':'text (url)','date':'date','number':'numeric','drop_down':'text + check/lookup','checkbox':'boolean','list_relationship':'join table','email':'text (email)','native multi-list':'n/a'}
# record type -> (target table, table status, phase, grain note)
T={
 'Website Pages':('website_pages','existing_extend','2'),
 'Blogs':('website_pages','existing_extend','4'),
 'Location Pages':('website_pages','existing_extend','4'),
 'Services':('services','existing_extend','2'),
 'Service Areas':('service_areas','proposed','2'),
 'Competitors':('competitors','existing_extend','4'),
 'Keywords':('keywords','proposed','4'),
 'Competitor Keyword Gaps':('competitor_keyword_gaps','proposed','4'),
 'Technical SEO Issues':('technical_seo_issues','proposed','4'),
 'Monthly Rankings Reports':('seo_reports','existing_extend','4'),
 'Buyer Questions':('buyer_questions','proposed','2'),
 'AI Query Observations':('ai_query_observations','proposed','2'),
 'AI Citations':('ai_citations','proposed','2'),
 'AI Brand Mentions':('ai_brand_mentions','proposed','2'),
 'Monthly AI Visibility Reports':('ai_visibility_reports','proposed','2'),
 '01 | Business & Expert Entities':('authority_entities','proposed','4'),
 'Business Entity Profiles':('authority_entity_profiles','proposed','4'),
 'Expert Entity Profiles':('authority_entity_profiles','proposed','4'),
 'Associations & Partnerships':('authority_memberships','proposed','4'),
 'Authority Baselines':('authority_baselines','proposed','4'),
 'Authority Opportunities':('authority_opportunities','proposed','4'),
 'Awards & Certifications':('authority_credentials','proposed','4'),
 'Backlinks':('backlinks','proposed','4'),
 'Business Citations':('business_citations','proposed','4'),
 'Google Maps Listings':('maps_listings','proposed','4'),
 'Media Features & Brand Mentions':('media_features','proposed','4'),
 'Projects & Case Studies':('projects','proposed','4'),
 'Reviews':('reviews','proposed','4'),
 # extension
 'Google Ads/Campaigns':('ads_campaigns','proposed','4 (gated)'),
 'Google Ads/Reporting':('ads_metric_snapshots','proposed','4 (gated)'),
 'Google Ads/Change Log':('ads_change_receipts','proposed','4 (gated)'),
 'Operations/Tools & Accounts':('marketing_tools','existing_extend','4'),
 'Operations/Domains':('client_domains','proposed','4'),
 'Operations/Contacts':('client_contacts','proposed','4'),
 'Operations/Automations':('automation_routines','proposed','4'),
 'Local SEO/Google Business Profiles':('gbp_profiles','proposed','4 (gated)'),
 'Local SEO/GBP Posts':('gbp_posts','proposed','4 (gated)'),
 'Local SEO/Local Rankings':('local_rank_runs','proposed','4 (gated)'),
 'Local SEO/Reporting':('gbp_metric_reports','proposed','4 (gated)'),
 'Business Authority Map/Reviews':('reviews','proposed','4'),
 'Website/Tasks':('fulfillment_task_refs','proposed','3'),
 'Website/Daily Health Log':('website_health_checks','proposed','4'),
}
COMMON={
 'Record Key':('record_key','proposed_column','Source lineage key; unique (client_id, record_key). Typed natural-key columns enforce identity, not this string alone.'),
 'Data Source':('data_source','proposed_column','Provenance'),
 'First Discovered':('first_discovered_on','proposed_column','Provenance'),
 'Last Verified':('last_verified_at','proposed_column','Provenance'),
 'Source URL':('source_url','proposed_column','Evidence reference'),
 'Verification Status':('verification_status','proposed_column','Shared lookup; option labels from registry col I'),
 'Provider Result ID':('provider_result_id','proposed_column','External identifier stored as text'),
 'Snapshot Date':('snapshot_date','proposed_column','Observation date; history is kept, not overwritten'),
 'First Seen':('first_seen_on','proposed_column','Provenance'),
 'Last Seen':('last_seen_on','proposed_column','Provenance'),
 'Evidence Notes':('evidence_notes','proposed_column','Evidence'),
 'Report URL':('report_url','proposed_column','Evidence reference'),
 'Reporting Month':('reporting_month','proposed_column','First day of month; unique with cohort columns'),
}
# (record type, field) -> (table, column, treatment, note)
O={
 ('Website Pages','Page URL'):('website_pages','page_path','existing_column','Existing unique (client_id, page_path). Path only today; full-URL and host normalization policy needed'),
 ('Website Pages','Canonical URL'):('website_pages','canonical_url','proposed_column','Registry key = normalized verified canonical URL; conflicts with existing page_path key - DECISION'),
 ('Website Pages','Title Tag'):('website_pages','page_title','existing_column',''),
 ('Website Pages','Meta Description'):('website_pages','meta_description','existing_column',''),
 ('Website Pages','Last Crawled'):('website_pages','last_crawled_at','existing_column',''),
 ('Website Pages','Index Status'):('website_pages','index_status','proposed_column','Existing is_indexable boolean cannot hold the dropdown states (unknown vs not indexable); keep both during transition'),
 ('Website Pages','H1'):('website_pages','h1','proposed_column','page_audits.h1_text holds the crawl observation today'),
 ('Website Pages','Page Type'):('website_pages','page_type','proposed_column','page_audits.page_type exists as crawl-derived value'),
 ('Website Pages','Page Markets'):('website_page_service_areas','(website_page_id, service_area_id)','join_table','Composite tenant-aware FK'),
 ('Website Pages','Page Services'):('website_page_services','(website_page_id, service_id)','join_table','Composite tenant-aware FK'),
 ('Blogs','Canonical URL'):('website_pages','canonical_url','computed_projection','Same page record; Blogs is a filtered view (page_type = blog), not a table'),
 ('Blogs','Content Status'):('website_pages','content_status','computed_projection','Same page record'),
 ('Blogs','Record Key'):('website_pages','record_key','computed_projection','Same page key as Website Pages'),
 ('Blogs','Published Date'):('website_pages','published_on','proposed_column','blog_posts.published_at exists for app-authored posts; link blog_posts -> website_pages only on verified identity'),
 ('Blogs','Content Topic'):('website_pages','content_topic','proposed_column','blog_posts.topic_category exists for app-authored posts'),
 ('Location Pages','Canonical URL'):('website_pages','canonical_url','computed_projection','Same page record; Location Pages is a filtered view'),
 ('Location Pages','Content Status'):('website_pages','content_status','computed_projection','Same page record'),
 ('Location Pages','Record Key'):('website_pages','record_key','computed_projection','Same page key as Website Pages'),
 ('Location Pages','City'):('service_areas','city','computed_projection','Via website_page_service_areas join'),
 ('Location Pages','State / Region'):('service_areas','state_region','computed_projection','Via website_page_service_areas join'),
 ('Services','Service Summary'):('services','description','existing_column','services = services the client sells (not Spearlance modules)'),
 ('Services','Service Slug'):('services','slug','proposed_column','Registry key = stable slug; existing unique is (client_id, name). Alias table for renamed slugs'),
 ('Services','Target URL'):('services','target_page_id','proposed_column','FK to website_pages instead of free URL; keep raw URL if unresolved'),
 ('Service Areas','City'):('service_areas','city','proposed_table_column','Existing client_service_locations is a service x city matrix (different grain); client_locations is physical NAP - DECISION on reuse'),
 ('Competitors','Competitor Domain'):('competitors','domain','proposed_column','Existing website_url is free text and unique is (client_id, name); registry key = domain + market + type'),
 ('Competitors','Competitor Type'):('competitors','competitor_type','proposed_column',''),
 ('Competitors','Target Market'):('competitors','target_market','proposed_column',''),
 ('Competitors','Average Position'):('competitor_observations','average_position','proposed_table_column','Dated provider metric; observation table, not identity'),
 ('Competitors','Estimated Organic Keywords'):('competitor_observations','estimated_organic_keywords','proposed_table_column','Observation'),
 ('Competitors','Estimated Organic Traffic'):('competitor_observations','estimated_organic_traffic','proposed_table_column','Observation'),
 ('Competitors','Shared Keywords'):('competitor_observations','shared_keywords','proposed_table_column','Observation'),
 ('Competitors','Snapshot Date'):('competitor_observations','snapshot_date','proposed_table_column','Observation'),
 ('Keywords','Organic Position'):('serp_snapshots','position','existing_column','Observation. serp_snapshots unique lacks engine/device/locale - extend before use'),
 ('Keywords','Search Volume'):('serp_snapshots','search_volume','existing_column','Observation'),
 ('Keywords','Keyword Difficulty'):('serp_snapshots','keyword_difficulty','existing_column','Observation'),
 ('Keywords','CPC'):('serp_snapshots','cpc','existing_column','Observation; needs currency'),
 ('Keywords','Snapshot Date'):('serp_snapshots','snapshot_date','existing_column','Observation'),
 ('Keywords','Target Market'):('keywords','target_market','proposed_table_column','Part of keyword identity (query + engine + language + market + device)'),
 ('Keywords','Keyword Target Pages'):('keyword_target_pages','(keyword_id, website_page_id)','join_table','Composite tenant-aware FK'),
 ('Keywords','Target URL'):('keywords','target_url_raw','proposed_table_column','Kept only when no verified page match; otherwise use join'),
 ('Technical SEO Issues','Affected Pages'):('technical_seo_issue_pages','(issue_id, website_page_id)','join_table','Composite tenant-aware FK'),
 ('Monthly Rankings Reports','Reporting Month'):('seo_reports','report_date','existing_column','Existing reports are PDF-extraction grain; confirm semantics match before reuse'),
 ('Monthly Rankings Reports','Top 3 Keywords'):('seo_reports','keywords_top_3','existing_column',''),
 ('Monthly Rankings Reports','Top 10 Keywords'):('seo_reports','keywords_top_10','existing_column',''),
 ('Monthly Rankings Reports','Tracked Keywords'):('seo_reports','keywords_total','existing_column',''),
 ('Monthly Rankings Reports','Report URL'):('seo_reports','pdf_url','existing_column',''),
 ('Buyer Questions','Answering Pages'):('buyer_question_pages','(buyer_question_id, website_page_id)','join_table','Composite tenant-aware FK; edge "answered by page"'),
 ('Buyer Questions','Related Markets'):('buyer_question_service_areas','(buyer_question_id, service_area_id)','join_table','Composite tenant-aware FK'),
 ('Buyer Questions','Related Services'):('buyer_question_services','(buyer_question_id, service_id)','join_table','Composite tenant-aware FK'),
 ('Buyer Questions','Answering URL'):('buyer_questions','answering_url_raw','proposed_table_column','Raw value kept only when no verified page match'),
 ('Buyer Questions','Buyer Journey Stage'):('buyer_questions','stage_client_label','proposed_table_column','Client-specific stage wording, preserved as source text. Not the canonical stage (D5: the five fixed stages are canonical)'),
 ('Buyer Questions','Buyer Stage'):('buyer_questions','stage_key','proposed_table_column','Canonical stage (D5, 2026-12-10): FK to the fixed five-row buyer_journey_stages lookup'),
 ('Buyer Questions','Buyer Journey Stage Text'):('buyer_questions','stage_source_text','proposed_table_column','Original wording preserved'),
 ('Buyer Questions','Answer Coverage'):('buyer_question_evaluations','coverage_state','proposed_table_column','Evaluation is dated and versioned; current state is a view'),
 ('Buyer Questions','Answer Score'):('buyer_question_evaluations','answer_score','proposed_table_column','Evaluation'),
 ('Buyer Questions','Coverage Rationale'):('buyer_question_evaluations','coverage_rationale','proposed_table_column','Evaluation'),
 ('Buyer Questions','Current Answer'):('buyer_question_evaluations','current_answer','proposed_table_column','Evaluation'),
 ('Buyer Questions','Recommended Answer'):('buyer_question_evaluations','recommended_answer','proposed_table_column','Evaluation'),
 ('Buyer Questions','Answer Improvement'):('buyer_question_evaluations','answer_improvement','proposed_table_column','Evaluation'),
 ('Buyer Questions','Evidence Type'):('buyer_question_evidence','evidence_type','proposed_table_column','heard / searched / inferred; labels from registry'),
 ('Buyer Questions','Evidence Notes'):('buyer_question_evidence','evidence_notes','proposed_table_column','Evidence observation'),
 ('Buyer Questions','Source URL'):('buyer_question_evidence','source_url','proposed_table_column','Evidence observation'),
 ('Buyer Questions','Question Source ID'):('buyer_question_evidence','source_record_id','proposed_table_column','Evidence observation'),
 ('Buyer Questions','Question Demand'):('buyer_question_evidence','question_demand','proposed_table_column','Observed demand; keep separate from modeled volume'),
 ('Buyer Questions','Modeled AI Prompt Volume'):('buyer_question_evidence','modeled_ai_prompt_volume','proposed_table_column','Modeled, not observed - label as such'),
 ('Buyer Questions','Snapshot Date'):('buyer_question_evidence','snapshot_date','proposed_table_column','Evidence observation'),
 ('Buyer Questions','Provider Result ID'):('buyer_question_evidence','provider_result_id','proposed_table_column','Evidence observation'),
 ('Buyer Questions','Data Source'):('buyer_question_evidence','data_source','proposed_table_column','Evidence observation'),
 ('Authority Opportunities','Opportunity Services'):('authority_opportunity_services','(opportunity_id, service_id)','join_table','Composite tenant-aware FK'),
 ('Backlinks','Linked Website Pages'):('backlinks','target_page_id','proposed_table_column','Single FK (a link has one destination); raw Destination URL kept'),
 ('Backlinks','Provider Domain Rank'):('backlink_observations','provider_domain_rank','proposed_table_column','Dated provider metric'),
 ('Backlinks','Provider Link Rank'):('backlink_observations','provider_link_rank','proposed_table_column','Dated provider metric'),
 ('Backlinks','Provider Spam Score'):('backlink_observations','provider_spam_score','proposed_table_column','Dated provider metric'),
 ('Backlinks','Source HTTP Status'):('backlink_observations','source_http_status','proposed_table_column','Observation'),
 ('Backlinks','Target HTTP Status'):('backlink_observations','target_http_status','proposed_table_column','Observation'),
 ('Backlinks','Link Status'):('backlink_observations','link_status','proposed_table_column','Observation'),
 ('Backlinks','Snapshot Date'):('backlink_observations','snapshot_date','proposed_table_column','Observation'),
 ('Google Maps Listings','Google Place ID'):('maps_listings','google_place_id','proposed_table_column','For the client own listing, reconcile with client_locations.google_place_id (existing)'),
 ('Google Maps Listings','Google Maps Query'):('maps_listing_observations','maps_query','proposed_table_column','Ranking observation'),
 ('Google Maps Listings','Maps Position'):('maps_listing_observations','maps_position','proposed_table_column','Ranking observation'),
 ('Google Maps Listings','Maps Search Center'):('maps_listing_observations','search_center','proposed_table_column','Ranking observation'),
 ('Google Maps Listings','Rating'):('maps_listing_observations','rating','proposed_table_column','Observation'),
 ('Google Maps Listings','Review Count'):('maps_listing_observations','review_count','proposed_table_column','Observation'),
 ('Google Maps Listings','Snapshot Date'):('maps_listing_observations','snapshot_date','proposed_table_column','Observation'),
 ('Media Features & Brand Mentions','Featured Services'):('media_feature_services','(media_feature_id, service_id)','join_table','Composite tenant-aware FK'),
 ('Projects & Case Studies','Project Markets'):('project_service_areas','(project_id, service_area_id)','join_table','Composite tenant-aware FK'),
 ('Projects & Case Studies','Project Services'):('project_services','(project_id, service_id)','join_table','Composite tenant-aware FK'),
 ('Reviews','Review Markets'):('review_service_areas','(review_id, service_area_id)','join_table','Composite tenant-aware FK'),
 ('Reviews','Review Services'):('review_services','(review_id, service_id)','join_table','Composite tenant-aware FK'),
 ('Business Entity Profiles','Entity Name'):('authority_entities','name','proposed_table_column','Profile rows reference an entity (entity_kind = business)'),
 ('Expert Entity Profiles','Entity Name'):('authority_entities','name','proposed_table_column','Profile rows reference an entity (entity_kind = expert)'),
 # extension
 ('Google Ads/Campaigns','Google Ads Account'):('ads_campaigns','account_id','proposed_table_column','FK to marketing_tools / account record; Ads customer ID stored as text'),
 ('Google Ads/Campaigns','Campaign Landing Pages'):('ads_campaign_pages','(campaign_id, website_page_id)','join_table','Composite tenant-aware FK'),
 ('Google Ads/Reporting','Reported Campaigns'):('ads_metric_snapshots','campaign_id','proposed_table_column','Nullable: account-level and campaign-level grains must not be summed'),
 ('Google Ads/Change Log','Affected Campaigns'):('ads_change_receipt_campaigns','(change_id, campaign_id)','join_table',''),
 ('Operations/Tools & Accounts','Platform'):('-','-','deferred','Registry state: Blocked; wrong semantics. Replaced by Tool Platform'),
 ('Operations/Tools & Accounts','Tool Platform'):('marketing_tools','name','existing_column','Confirm name vs a separate platform column; marketing_tools.credentials_notes must be audited before reuse'),
 ('Operations/Tools & Accounts','Account Owner'):('marketing_tools','owner','existing_column',''),
 ('Operations/Domains','Hosting and DNS Accounts'):('client_domain_accounts','(domain_id, tool_id)','join_table',''),
 ('Operations/Automations','Connected Tools'):('automation_routine_tools','(routine_id, tool_id)','join_table',''),
 ('Local SEO/Google Business Profiles','GBP Location Resource ID'):('gbp_profiles','location_resource_id','proposed_table_column','client_locations.gbp_location_id exists - reconcile; one profile per verified resource ID'),
 ('Local SEO/Google Business Profiles','Google Place ID'):('client_locations','google_place_id','existing_column','Existing column on canonical location'),
 ('Local SEO/Google Business Profiles','GBP Business Hours'):('gbp_profiles','hours_observed','proposed_table_column','Observed listing hours; canonical hours live in client_locations.hours'),
 ('Local SEO/Google Business Profiles','GBP Management Account'):('gbp_profiles','management_account_id','proposed_table_column','FK to account record'),
 ('Local SEO/Google Business Profiles','Authority Map Listing'):('gbp_profiles','maps_listing_id','proposed_table_column','FK to maps_listings'),
 ('Local SEO/Google Business Profiles','GBP Service Areas'):('gbp_profile_service_areas','(gbp_profile_id, service_area_id)','join_table',''),
 ('Local SEO/Google Business Profiles','Related Business Citations'):('gbp_profile_citations','(gbp_profile_id, citation_id)','join_table',''),
 ('Local SEO/Google Business Profiles','GBP Website Pages'):('gbp_profile_pages','(gbp_profile_id, website_page_id)','join_table',''),
 ('Local SEO/GBP Posts','Post Profile'):('gbp_posts','gbp_profile_id','proposed_table_column','FK'),
 ('Local SEO/Local Rankings','Ranking Profile'):('local_rank_runs','gbp_profile_id','proposed_table_column','FK'),
 ('Local SEO/Local Rankings','Average Position'):('local_rank_runs','average_position','computed_projection','Derived from grid observations when they exist; store provider value only with provenance'),
 ('Local SEO/Reporting','Reported Profile'):('gbp_metric_reports','gbp_profile_id','proposed_table_column','FK'),
 ('Business Authority Map/Reviews','Reviewed Google Profile'):('reviews','gbp_profile_id','proposed_table_column','FK; reviews stay one canonical table shared by Local SEO and Authority'),
 ('Website/Tasks','Related Pages'):('fulfillment_task_refs','(source_entity_type, source_entity_id)','not_migrated','Tasks stay in ClickUp; SpearlanceOS stores only an external task reference'),
 ('Website/Daily Health Log','Related Tasks'):('fulfillment_task_refs','(source_entity_type, source_entity_id)','proposed_table_column','Health check links to external task reference'),
}
EXISTING_TABLE_COLS={('website_pages','page_path'),('website_pages','page_title'),('website_pages','meta_description'),('website_pages','last_crawled_at')}
hdr=['source_tab','module','record_type','logical_field','clickup_type','source_clickup_field_id','value_requirement','target_table','target_table_status','target_column','target_type','nullable','treatment','enum_mapping','record_key_logic','relation_target','source_default','refresh_default','phase','validation_state','notes']
rows=[]
def emit(tab,module,rt,key,field,ctype,fid,req,opts,keylogic,rel,src,refresh,extra=''):
    tbl,status,phase=T[key]
    col,treat,note=None,None,''
    if (key,field) in O:
        tbl2,col,treat,note=O[(key,field)]
        if tbl2!=tbl:
            tbl=tbl2
    elif ctype=='native multi-list':
        tbl,col,treat,note='-','-','not_applicable','ClickUp shared-membership rule. Not needed: one canonical table, modules are projections'
    elif field in COMMON:
        col,treat,note=COMMON[field]
        if status=='proposed': treat='proposed_table_column'
        if key in('Blogs','Location Pages'): treat='computed_projection'
    else:
        col=snake(field); treat='proposed_table_column' if status=='proposed' else 'proposed_column'
        if key in('Blogs','Location Pages'): treat='computed_projection'
    if treat=='join_table': ttype='join table'
    else: ttype=TYPE.get(ctype,ctype)
    if treat in('deferred','not_applicable'): ttype='-'
    known_existing={'website_pages','services','competitors','seo_reports','serp_snapshots','marketing_tools','client_locations'}
    tstatus='existing_extend' if tbl in known_existing else ('-' if tbl=='-' else 'proposed')
    nullable='NOT NULL' if (req=='Required' and treat not in('deferred','not_applicable','join_table','computed_projection')) else ('-' if ttype=='-' else 'NULL')
    enum='' 
    if ctype=='drop_down':
        n=len([o for o in re.split(r'[\n;|]',opts) if o.strip()]) if opts else 0
        enum=f'{n} option(s) in source; label->value mapping pending approval' if n else 'options not listed in source row; pending'
    val='candidate (rc.2, unreviewed)'
    if treat=='deferred': val='deferred - decision needed'
    if 'DECISION' in note: val='candidate - decision needed'
    if extra: note=(note+' | ' if note else '')+extra
    rows.append([tab,module,rt,field,ctype,fid,req,tbl,tstatus,col,ttype,nullable,treat,enum,keylogic,rel,src,refresh,phase,val,note])
for r in csv.DictReader(open(SRC+'/registry.csv')):
    emit('Registry',r['Area'],r['List type'],r['List type'],r['Field'],r['Type'],r['Canonical ID / binding'],r['Value requirement'],r['Option labels and IDs'],r['Key logic (client-scoped)'],r['Relationship target'],r['Source (register default)'],r['Refresh (register default)'])
for r in csv.DictReader(open(SRC+'/module_extension.csv')):
    key=r['Module']+'/'+r['List']
    if key not in T: T[key]=('-','-','-')
    emit('Module extension (sandbox)',r['Module'],r['List'],key,r['Field / rule'],r['Type'],r['Field ID'],'',r['Options / target List ID'] if r['Type']=='drop_down' else '','',r['Options / target List ID'] if r['Type'] in('list_relationship','native multi-list') else '','','',extra='Sandbox state: '+r['State'])
w=csv.writer(open(OUT,'w',newline=''));w.writerow(hdr);w.writerows(rows)
import collections
print(len(rows),collections.Counter(r[12] for r in rows))
print(collections.Counter(r[8] for r in rows))
print(sorted(set(r[7] for r in rows)))
