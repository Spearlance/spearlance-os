import {inspectSite} from './site.ts';
import assert from 'node:assert/strict';
const base="https://roofers.com/";
let routes,ip,reads;
const defaults=()=>{
 ip='8.8.8.8';
 reads=[];
 routes={'robots.txt':'User-agent: *\nDisallow: /private','':'<html><h1>Local company</h1> A very long public family owned business providing commercial roofing across several states. <a href="/contact">Contact</a><a href="/about">About</a><a href="https://competitor.com/different">Different</a><a href="/service-areas/austin">Austin</a><img alt="Houzz Award 2025" /></html>',
 'contact':'<div>Our only office is in Texas. For questions about opening times or appointment availability call (415) 222-3333 or our manager. <script>{"streetAddress":"121 Main Street"}</script></div>',
 'about':'<div>We have been a proud independently owned company since 1997 serving all of central Texas.</div>',
 'sitemap.xml':'<urlset><loc>https://roofers.com/roofing-in-austin-tx</loc><loc>https://roofers.com/blog/best-in-austin</loc><loc>https://internal.local/roofing-in-austin-tx</loc></urlset>'}
}
globalThis.fetch=async url=>{
 const u=new URL(url); reads.push(url);
 if(u.host==='dns.google')return Response.json({Status:0,Answer:u.searchParams.get("type")==="A"?[{type:1,data:ip}]:[]});
 assert.equal(u.host,'roofers.com');
 return routes[u.pathname.slice(1)] instanceof Response?routes[u.pathname.slice(1)]:new Response(routes[u.pathname.slice(1)]||"",{status:routes[u.pathname.slice(1)]?200:404});
}
const run=()=>inspectSite("roofers.com","Austin","TX");
defaults();let r=await run();
assert.equal(r.location_pages,"found");assert.equal(r.page_urls.length,2);
assert.equal(r.multi_location,false);assert.equal(r.award_urls.length,1);
assert(r.owner_evidence.length);assert.equal(r.scanned,3);assert(!JSON.stringify(r).includes('222-3333'));
defaults();routes['contact']=routes['contact'].replace('Our only office is','We have three locations');
assert.equal((await run()).multi_location,true);
defaults();delete routes.contact;delete routes.about;delete routes['sitemap.xml'];
assert.equal((await run()).multi_location,null);
defaults();routes['robots.txt']='User-agent: *\nDisallow: /';
assert.equal((await run()).status,'robots_blocked');assert(!reads.includes(base));
defaults();ip='127.0.0.1';assert.equal((await run()).status,'unavailable');assert(reads.every(s=>s.includes('dns.google/resolve?')));
defaults();routes['']=Response.redirect('https://outsider.com/home');delete routes['sitemap.xml'];assert.equal((await run()).scanned,0);
assert(!reads.some(url=>url.startsWith('https://outsider.com')));
defaults();for (const d of ["127.0.0.1","localhost","name.local","foo.bar:8443","alice@foo.com","[::1]","roofers.com/bad"])assert.equal((await inspectSite(d,"Austin","TX")).status,"rejected_host");
assert.equal(reads.length,0);
defaults();routes['sitemap.xml']='<urlset><loc>https://roofers.com/blog/austin-tx</loc></urlset>';routes['']=routes[''].replace('service-areas/austin','locations');
assert.equal((await run()).location_pages,'none_found');
console.log('PASS');
