// Script.js — Smart Ride Optimizer (COMPLETE ADVANCED VERSION)
// Flow: Vehicle → Add Rides → Assign Driver → Optimize
// Features: JS-side merge preview, similarity bar, hover tooltips,
//           weight toggle, node manager, stats panel, copy output

'use strict';

// ══════════════════════════════════════════════════
//  GRAPH DATA  (must match ride.cpp exactly)
// ══════════════════════════════════════════════════
const DEFAULT_LOCATIONS = [
    "Shivajinagar","Kothrud","Hadapsar","Hinjewadi",
    "Viman Nagar","Swargate","Aundh","Koregaon Park",
    "Wakad","Katraj"
];

const DEFAULT_POSITIONS = [
    [0.44,0.33],[0.25,0.47],[0.76,0.60],[0.11,0.30],
    [0.81,0.36],[0.46,0.64],[0.26,0.21],[0.65,0.38],
    [0.16,0.40],[0.46,0.83]
];

const DEFAULT_EDGES = [
    [0,1,7],[0,3,5],[0,5,4],[0,7,5],[0,6,8],
    [1,4,12],[1,5,10],[1,8,9],[1,6,6],
    [2,8,8],[2,9,15],[2,7,6],[2,5,8],[2,4,11],
    [3,6,9],[3,8,5],
    [4,7,7],[4,5,6],
    [5,9,9],[5,7,7],
    [6,8,3],
    [8,3,5]
];

let LOCATIONS = [...DEFAULT_LOCATIONS];
let NODE_POS   = DEFAULT_POSITIONS.map(p=>[...p]);
let EDGES      = DEFAULT_EDGES.map(e=>[...e]);

// ══════════════════════════════════════════════════
//  STATE
// ══════════════════════════════════════════════════
let selectedCap     = 2;
let rideCounter     = 0;
let driverAssigned  = false;
let assignedDriver  = -1;
let showWeights     = true;
let hoveredNode     = -1;

// Graph highlight state
let hlMergedEdges     = new Set();
let hlSepEdges        = new Set();
let hlDriverNode      = -1;
let hlPickups         = [];
let hlDrops           = [];
let hlRouteTotalDist  = -1;   // set from C++ output; shown as canvas badge (-1 = hidden)

// Animation state
let _animRaf      = null;   // current requestAnimationFrame handle
let _animPhase    = 0;      // 0..1 progress per edge segment
let _animEdges    = [];     // ordered list of {u,v} to animate
let _animColor    = '#00f5a0';
let _animDoneIdx  = 0;      // edges fully drawn so far

// ══════════════════════════════════════════════════
//  DIJKSTRA  — precomputed all-pairs table (mirrors ride.cpp exactly)
// ══════════════════════════════════════════════════

// All-pairs distance + predecessor tables.
// Rebuilt by precomputeAll() whenever the graph changes.
let DIST = [];  // DIST[src][dst] = shortest distance
let PREV = [];  // PREV[src][dst] = predecessor of dst on shortest path from src

function buildAdj(){
    const n = LOCATIONS.length;
    const adj = Array.from({length:n},()=>[]);
    for(const [u,v,w] of EDGES){
        if(u<n && v<n){ adj[u].push([v,w]); adj[v].push([u,w]); }
    }
    return adj;
}

// Single-source Dijkstra — writes into DIST[src] and PREV[src]
function _dijkstraSingle(src, adj, n){
    DIST[src] = new Array(n).fill(Infinity);
    PREV[src] = new Array(n).fill(-1);
    DIST[src][src] = 0;
    // Min-heap simulation with sorted array
    const pq = [[0, src]];
    while(pq.length){
        pq.sort((a,b)=>a[0]-b[0]);
        const [d, u] = pq.shift();
        if(d > DIST[src][u]) continue;
        for(const [v, w] of adj[u]){
            const nd = DIST[src][u] + w;
            if(nd < DIST[src][v]){
                DIST[src][v] = nd;
                PREV[src][v] = u;
                pq.push([nd, v]);
            }
        }
    }
}

// Rebuild all-pairs table. Call this after any graph change.
function precomputeAll(){
    const n = LOCATIONS.length;
    const adj = buildAdj();
    DIST = [];
    PREV = [];
    for(let s = 0; s < n; s++) _dijkstraSingle(s, adj, n);
}

// Reconstruct shortest path s→t using PREV table
function getPath(s, t){
    if(!DIST[s] || DIST[s][t] === Infinity) return [];
    const path = [];
    for(let cur = t; cur !== -1; cur = PREV[s][cur]) path.unshift(cur);
    return path[0] === s ? path : [];
}

// Shortest distance between a and b (matches C++ D())
function D(a, b){
    if(!DIST[a]) return Infinity;
    return DIST[a][b];
}

// ══════════════════════════════════════════════════
//  VEHICLE SELECTION
// ══════════════════════════════════════════════════

// Explicit capacity map — single source of truth
const VEHICLE_CAP = { Bike: 2, Car: 4, Van: 7 };

function selectVehicle(el){
    // 1. Remove 'selected' class from ALL cards
    document.querySelectorAll('.vcard').forEach(c => {
        c.classList.remove('sel');
        c.classList.remove('selected');
    });

    // 2. Highlight the clicked card
    el.classList.add('sel');
    el.classList.add('selected');

    // 3. Resolve capacity: prefer explicit map, fall back to data-cap attribute
    const vName = (el.querySelector('.vnam') || {}).textContent || '';
    const mappedCap = VEHICLE_CAP[vName.trim()];
    selectedCap = (mappedCap !== undefined)
        ? mappedCap
        : (parseInt(el.dataset.cap) || 2);

    // 4. Sync hidden #cap input (used by any form-based submission)
    const capInput = document.getElementById('cap');
    if (capInput) capInput.value = selectedCap;

    // 5. Reset driver assignment since capacity changed
    if (driverAssigned) resetDriverAssignment();

    toast('Vehicle: ' + vName.trim() + ' (' + selectedCap + ' seats)');
}

// ══════════════════════════════════════════════════
//  RIDE MANAGEMENT
// ══════════════════════════════════════════════════
function fillSelect(sel, defaultVal){
    const prev = (defaultVal !== undefined) ? defaultVal : (parseInt(sel.value)||0);
    sel.innerHTML='';
    LOCATIONS.forEach((name,i)=>{
        const o=document.createElement('option');
        o.value=i; o.textContent=i+': '+name;
        if(i===prev) o.selected=true;
        sel.appendChild(o);
    });
}

function addRide(){
    const wrap=document.getElementById('rides');
    if(wrap.querySelectorAll('.ride-row').length>=5){ toast('Max 5 rides'); return; }

    const id=rideCounter++;
    const num=wrap.querySelectorAll('.ride-row').length+1;
    const div=document.createElement('div');
    div.className='ride-row'; div.dataset.rid=id;

    div.innerHTML=
        `<div class="ride-head">`+
            `<span class="ride-badge">RIDE ${num}</span>`+
            `<button class="btn-remove" onclick="removeRide(this)">✕</button>`+
        `</div>`+
        `<div class="ride-selects">`+
            `<div class="sel-group"><label>📍 Pickup</label><select id="pu-${id}"></select></div>`+
            `<div class="sel-group"><label>🏁 Drop</label><select id="dr-${id}"></select></div>`+
        `</div>`;

    wrap.appendChild(div);
    fillSelect(document.getElementById('pu-'+id), 0);
    fillSelect(document.getElementById('dr-'+id), Math.min(1,LOCATIONS.length-1));

    reNumberRides();
    onRidesChanged();
}

function removeRide(btn){
    btn.closest('.ride-row').remove();
    reNumberRides();
    onRidesChanged();
}

function reNumberRides(){
    document.querySelectorAll('.ride-badge').forEach((b,i)=>{ b.textContent='RIDE '+(i+1); });
}

function getRides(){
    const rows=document.querySelectorAll('.ride-row');
    const result=[];
    rows.forEach(row=>{
        const id=row.dataset.rid;
        const pu=parseInt(document.getElementById('pu-'+id)?.value??0);
        const dr=parseInt(document.getElementById('dr-'+id)?.value??0);
        result.push({id,pu,dr});
    });
    return result;
}

// Called whenever rides change — auto-assigns driver and shows optimize step
function onRidesChanged(){
    const rides=getRides();
    const driverStep=document.getElementById('driverStep');
    const optimizeStep=document.getElementById('optimizeStep');

    if(rides.length>0){
        driverStep.style.display='flex';
        optimizeStep.style.display='flex';   // show optimize immediately
        autoAssignDriver();                  // compute driver silently
    } else {
        driverStep.style.display='none';
        optimizeStep.style.display='none';
        resetDriverAssignment();
    }
}

function resetDriverAssignment(){
    driverAssigned=false; assignedDriver=-1;
    hlRouteTotalDist=-1;   // hide distance badge
    const nameEl=document.getElementById('driverName');
    const metaEl=document.getElementById('driverMeta');
    if(nameEl) nameEl.textContent='—';
    if(metaEl) metaEl.textContent='Computing nearest driver…';
    const mp=document.getElementById('mergePreview');
    if(mp) mp.style.display='none';
    // Clear highlights
    hlMergedEdges.clear(); hlSepEdges.clear();
    hlDriverNode=-1; hlPickups=[]; hlDrops=[];
    drawGraph();
}

// ══════════════════════════════════════════════════
//  ROUTE SIMILARITY
// ══════════════════════════════════════════════════
function similarity(pathA, pathB){
    const s1=new Set(), s2=new Set();
    for(let i=0;i+1<pathA.length;i++) s1.add(Math.min(pathA[i],pathA[i+1])+'-'+Math.max(pathA[i],pathA[i+1]));
    for(let i=0;i+1<pathB.length;i++) s2.add(Math.min(pathB[i],pathB[i+1])+'-'+Math.max(pathB[i],pathB[i+1]));
    let common=0;
    for(const e of s1) if(s2.has(e)) common++;
    const minLen=Math.min(s1.size,s2.size);
    return minLen===0 ? 0 : (common/minLen)*100;
}

// ══════════════════════════════════════════════════
//  JS-SIDE MERGE (for preview only — real result from C++)
// ══════════════════════════════════════════════════
function jsMerge(driver, rides, cap){
    if(!rides.length) return {cost:0,order:[],valid:false};
    const stops=[];
    for(let i=0;i<rides.length;i++){
        stops.push({node:rides[i].pu,type:0,ride:i});
        stops.push({node:rides[i].dr,type:1,ride:i});
    }
    const perm=stops.map((_,i)=>i);
    let best=Infinity, bestOrder=null;

    function permute(arr,l){
        if(l===arr.length){
            const puIdx=new Array(rides.length).fill(-1);
            const drIdx=new Array(rides.length).fill(-1);
            for(let i=0;i<arr.length;i++){
                const s=stops[arr[i]];
                if(s.type===0) puIdx[s.ride]=i; else drIdx[s.ride]=i;
            }
            for(let i=0;i<rides.length;i++) if(puIdx[i]>=drIdx[i]) return;
            let inCar=0;
            for(let i=0;i<arr.length;i++){
                inCar+=(stops[arr[i]].type===0)?1:-1;
                if(inCar>cap) return;
            }
            let cost=D(driver,stops[arr[0]].node);
            for(let i=0;i+1<arr.length;i++) cost+=D(stops[arr[i]].node,stops[arr[i+1]].node);
            if(cost<best){ best=cost; bestOrder=arr.map(i=>stops[i]); }
            return;
        }
        for(let i=l;i<arr.length;i++){
            [arr[l],arr[i]]=[arr[i],arr[l]];
            permute(arr,l+1);
            [arr[l],arr[i]]=[arr[i],arr[l]];
        }
    }

    if(stops.length<=8) permute(perm,0);
    else {
        // greedy fallback for large sets
        const used=new Set(), order=[], pickedUp=new Set();
        let cur=driver;
        while(order.length<stops.length){
            let bestD=Infinity,bestIdx=-1;
            for(let i=0;i<stops.length;i++){
                if(used.has(i)) continue;
                if(stops[i].type===1 && !pickedUp.has(stops[i].ride)) continue;
                const dd=D(cur,stops[i].node);
                if(dd<bestD){ bestD=dd; bestIdx=i; }
            }
            if(bestIdx===-1) break;
            used.add(bestIdx);
            if(stops[bestIdx].type===0) pickedUp.add(stops[bestIdx].ride);
            order.push(stops[bestIdx]);
            cur=stops[bestIdx].node;
        }
        if(order.length===stops.length){
            let cost=D(driver,order[0].node);
            for(let i=0;i+1<order.length;i++) cost+=D(order[i].node,order[i+1].node);
            best=cost; bestOrder=order;
        }
    }

    if(best===Infinity) return {cost:0,order:[],valid:false};
    return {cost:best,order:bestOrder,valid:true};
}

// ══════════════════════════════════════════════════
//  AUTO DRIVER ASSIGNMENT (runs silently on ride change)
//  No button required — called automatically by onRidesChanged()
// ══════════════════════════════════════════════════
function autoAssignDriver(){
    const rides=getRides().filter(r=>r.pu!==r.dr);
    if(!rides.length){ resetDriverAssignment(); return; }

    // Best shared driver = minimise total distance to all pickups
    let bestD=-1, bestCost=Infinity;
    for(let d=0;d<LOCATIONS.length;d++){
        let cost=0;
        for(const r of rides) cost+=D(d,r.pu);
        if(cost<bestCost){ bestCost=cost; bestD=d; }
    }

    assignedDriver=bestD;
    driverAssigned=true;

    // Update driver card
    const nameEl=document.getElementById('driverName');
    const metaEl=document.getElementById('driverMeta');
    if(nameEl) nameEl.textContent='AUTO: '+LOCATIONS[bestD];
    if(metaEl) metaEl.textContent=
        'Nearest to all pickups · '+bestCost+' km coverage · Node '+bestD;

    // --- Individual cost preview
    let indivCost=0;
    for(const r of rides){
        let bC=Infinity;
        for(let d=0;d<LOCATIONS.length;d++){
            const dd=D(d,r.pu);
            if(dd<bC) bC=dd;
        }
        indivCost+=bC+D(r.pu,r.dr);
    }

    // --- Merged cost (JS preview)
    const mg=jsMerge(bestD,rides,selectedCap);

    // --- Similarity
    let sim=100;
    if(rides.length>=2){
        sim=similarity(getPath(rides[0].pu,rides[0].dr),getPath(rides[1].pu,rides[1].dr));
    }

    const canMerge = mg.valid && (rides.length === 1 || (sim >= 40 && mg.cost <= indivCost));
    const savings  = Math.max(0, indivCost - mg.cost);


    // Show merge preview panel
    const mp=document.getElementById('mergePreview');
    if(mp) mp.style.display='block';

    const pct=Math.round(sim);
    const fill=document.getElementById('simBarFill');
    if(fill){
        fill.style.width=pct+'%';
        fill.style.background=
            pct>=60?'linear-gradient(90deg,#38b6ff,#00f5a0)':
            pct>=30?'linear-gradient(90deg,#ffd166,#38b6ff)':
            '#ff6b6b';
    }
    const simValEl=document.getElementById('simVal');
    if(simValEl) simValEl.textContent=pct+'%';

    const pill=document.getElementById('mergePill');
    if(pill){
        if(canMerge){
            pill.textContent='✅ WILL MERGE'; pill.className='merge-pill yes';
        } else {
            pill.textContent='⚠ SEPARATE';   pill.className='merge-pill no';
        }
    }

    const indivEl=document.getElementById('previewIndiv');
    const mergedEl=document.getElementById('previewMerged');
    const savingsEl=document.getElementById('savingsVal');
    if(indivEl)   indivEl.textContent=indivCost+' km';
    if(mergedEl)  mergedEl.textContent=(mg.valid?mg.cost:'N/A')+' km';
    if(savingsEl) savingsEl.textContent=canMerge?'+'+savings+' km saved':'0 km';

    // Highlight driver on graph
    hlDriverNode=bestD;
    hlPickups=rides.map(r=>r.pu);
    hlDrops=rides.map(r=>r.dr);
    hlMergedEdges.clear(); hlSepEdges.clear();
    drawGraph();

    setStatus('AUTO DRIVER: '+LOCATIONS[bestD]+' · '+
        (canMerge?'Rides WILL merge — save '+savings+' km':'Rides will run separately'));
}

// ══════════════════════════════════════════════════
//  RUN — send to C++ server
// ══════════════════════════════════════════════════
async function run(){
    const rows = document.querySelectorAll('.ride-row');
    if(!rows.length){ toast('\u26a0 Add at least one ride first'); return; }

    // ── Validate rides before sending to backend
    const capToSend = selectedCap;
    let inputStr = '';
    let validCount = 0;
    let hasInvalid = false;

    rows.forEach(row => {
        const id = row.dataset.rid;
        const pu = parseInt(document.getElementById('pu-'+id)?.value ?? 0);
        const dr = parseInt(document.getElementById('dr-'+id)?.value ?? 0);
        inputStr += pu + ' ' + dr + '\n';
        if(pu !== dr) validCount++;
        else hasInvalid = true;
    });

    inputStr += capToSend + '\n';

    if(hasInvalid && validCount === 0){
        toast('\u26a0 All rides have same pickup & drop. Fix them first.');
        return;
    }
    if(hasInvalid){
        toast('\u26a0 Some rides have same pickup & drop — they will be rejected');
    }

    const rc = document.getElementById('resultCards');
    if(rc){
        rc.style.display = 'block';
        // Collapse raw output by default
        const rawPre = document.getElementById('output');
        const rawTog = document.getElementById('rcRawToggle');
        if(rawPre) rawPre.style.display = 'none';
        if(rawTog){ rawTog.textContent = '\u2325 Show Raw Output'; rawTog.classList.remove('open'); }
    }
    // Show loading state in status banner
    const statusEl = document.getElementById('rcStatus');
    const textEl   = document.getElementById('rcStatusText');
    if(statusEl){ statusEl.className = 'rc-status'; }
    if(textEl)  textEl.textContent = '\u23f3 Running C++ optimizer\u2026';

    try{
        const res = await fetch('/run',{
            method:'POST',
            headers:{'Content-Type':'application/json'},
            body:JSON.stringify({input:inputStr})
        });
        const text = await res.text();

        // Store raw text in hidden pre for copy
        document.getElementById('output').textContent = text;

        // Parse AUTO DRIVER and update driver card
        const isMerged = text.includes('STATUS: MERGED');
        const nameEl = document.getElementById('driverName');
        const metaEl = document.getElementById('driverMeta');
        if(isMerged){
            const m = text.match(/AUTO DRIVER:\s*(.+)/);
            const driverCity = m ? m[1].trim() : LOCATIONS[assignedDriver]||'—';
            if(nameEl) nameEl.textContent = 'AUTO: ' + driverCity;
            if(metaEl) metaEl.textContent = 'Shared driver (merged ride)';
        } else {
            const m = text.match(/AUTO DRIVER:\s*(.+)/);
            const driverCity = m ? m[1].trim() : (LOCATIONS[assignedDriver]||'—');
            if(nameEl) nameEl.textContent = 'AUTO: ' + driverCity;
            if(metaEl) metaEl.textContent = 'Separate drivers assigned per ride';
        }

        renderResultCards(text);
        parseAndHighlight(text);

    } catch(e){
        const rc = document.getElementById('resultCards');
        if(rc) rc.style.display = 'block';
        const out = document.getElementById('output');
        if(out){
            out.textContent = '❌ Server error: ' + e.message +
                '\n\nMake sure the server is running:\n  node Server.js';
            out.style.display = 'block';
        }
        const tog = document.getElementById('rcRawToggle');
        if(tog) tog.style.display = 'none';
    }
}

// ══════════════════════════════════════════════════
//  PARSE C++ OUTPUT → HIGHLIGHT GRAPH
// ══════════════════════════════════════════════════
function findNodeIdx(name){
    name=name.trim();
    let idx=LOCATIONS.indexOf(name);
    if(idx!==-1) return idx;
    idx=LOCATIONS.findIndex(l=>
        l.toLowerCase().includes(name.toLowerCase())||
        name.toLowerCase().includes(l.toLowerCase())
    );
    return idx;
}

function addPathEdges(from,to,edgeSet){
    const path=getPath(from,to);
    for(let i=0;i+1<path.length;i++) edgeSet.add(path[i]+'-'+path[i+1]);
}

function parseAndHighlight(text){
    hlMergedEdges.clear(); hlSepEdges.clear();
    hlPickups=[]; hlDrops=[];
    hlDriverNode=-1;

    const isMerged=/STATUS:\s*MERGED/.test(text);

    if(isMerged){
        // C++ exact output: "FINAL ROUTE:\nCityA -> CityB (pickup) -> CityC (drop)\n"
        // Match the full route line after FINAL ROUTE:
        const rm=text.match(/FINAL ROUTE:\r?\n(.+)/);
        if(rm){
            const routeLine=rm[1];

            // Split on " -> " to get segments like "Shivajinagar", "Swargate (pickup)", "Katraj (drop)"
            const parts=routeLine.split(' -> ');

            // Extract clean city names (remove "(pickup)"/"(drop)" suffix)
            const cleanParts=parts.map(s=>s.replace(/\s*\(pickup\)|\s*\(drop\)/gi,'').trim());
            const idxs=cleanParts.map(p=>findNodeIdx(p));

            // First node = driver starting location
            if(idxs.length>0 && idxs[0]>=0) hlDriverNode=idxs[0];

            // Add shortest-path edges between every consecutive pair in the route
            for(let i=0;i+1<idxs.length;i++){
                const a=idxs[i], b=idxs[i+1];
                if(a>=0 && b>=0) addPathEdges(a, b, hlMergedEdges);
            }

            // Collect pickup nodes: parts that end with "(pickup)"
            // Collect drop nodes: parts that end with "(drop)"
            for(let i=1;i<parts.length;i++){
                const part=parts[i].trim();
                const cityName=part.replace(/\s*\(pickup\)|\s*\(drop\)/gi,'').trim();
                const n=findNodeIdx(cityName);
                if(n<0) continue;
                if(/\(pickup\)/i.test(part) && !hlPickups.includes(n)) hlPickups.push(n);
                if(/\(drop\)/i.test(part)   && !hlDrops.includes(n))   hlDrops.push(n);
            }
        }

    } else {
        // NOT MERGED — C++ format:
        // "  Ride N: Driver=CITY | FROM -> TO (D km)"
        const sepRe = /Ride\s+\d+:\s*Driver=([^|]+)\|\s*(.+?)\s*->\s*(.+?)\s*\(\d/g;
        let m;
        while((m = sepRe.exec(text)) !== null){
            const dN  = findNodeIdx(m[1].trim());
            const pN  = findNodeIdx(m[2].trim());
            const drN = findNodeIdx(m[3].trim());
            if(dN  >= 0) hlDriverNode = dN;
            if(pN  >= 0 && !hlPickups.includes(pN))  hlPickups.push(pN);
            if(drN >= 0 && !hlDrops.includes(drN))   hlDrops.push(drN);
            if(dN  >= 0 && pN  >= 0) addPathEdges(dN,  pN,  hlSepEdges);
            if(pN  >= 0 && drN >= 0) addPathEdges(pN,  drN, hlSepEdges);
        }
    }

    drawGraph();
    // Trigger animated path after highlights are set
    // NOTE: isMerged already declared at top of this function — do NOT re-declare

    // ── Extract total route distance from C++ output (single source of truth)
    // Merged case: "Merged total : N km" else sum from "Individual total : N km"
    if(isMerged){
        const mm = text.match(/Merged total\s*:\s*(\d+)/);
        hlRouteTotalDist = mm ? parseInt(mm[1]) : -1;
    } else {
        // For separate routes, show individual total
        const im = text.match(/Individual total\s*:\s*(\d+)/);
        hlRouteTotalDist = im ? parseInt(im[1]) : -1;
    }

    if(isMerged && hlMergedEdges.size>0){
        _startPathAnimation([...hlMergedEdges], '#00f5a0');
    } else if(!isMerged && hlSepEdges.size>0){
        _startPathAnimation([...hlSepEdges], 'rgba(255,100,80,0.85)');
    }
    setStatus(isMerged
        ? '✅ Rides MERGED — green route animated on graph'
        : '⚠️  Rides NOT merged — separate red routes animated');
}

// ══════════════════════════════════════════════════
//  RESULT CARDS — parse C++ output and render structured UI
// ══════════════════════════════════════════════════
function renderResultCards(text){
    const isMerged = /STATUS:\s*MERGED/.test(text);

    // ── Show container
    const rc = document.getElementById('resultCards');
    rc.style.display = 'block';

    // ── 1. STATUS BANNER
    const statusEl = document.getElementById('rcStatus');
    const iconEl   = document.getElementById('rcStatusIcon');
    const textEl   = document.getElementById('rcStatusText');
    statusEl.className = 'rc-status ' + (isMerged ? 'merged' : 'not-merged');
    iconEl.textContent  = '\u25cf';
    textEl.textContent  = isMerged
        ? '\u2705 STATUS: MERGED — Rides combined into one vehicle'
        : '\u26a0\ufe0f STATUS: NOT MERGED — Rides running separately';

    // ── 2. DISTANCE METRICS
    const indivM  = text.match(/Individual total\s*[:\-]\s*(\d+)/);
    const mergedM = text.match(/Merged total\s*[:\-]\s*(\d+)/);
    const indiv   = indivM  ? parseInt(indivM[1])  : 0;
    const merged  = mergedM ? parseInt(mergedM[1]) : 0;
    const saved   = Math.max(0, indiv - merged);

    document.getElementById('rcIndiv').textContent  = indiv  || '—';
    document.getElementById('rcMerged').textContent = (isMerged && merged) ? merged : '—';
    document.getElementById('rcSaved').textContent  = (isMerged && saved > 0) ? '+' + saved : (isMerged ? '0' : '—');

    // ── 3. FINAL ROUTE CARD (merged only)
    const routeCard  = document.getElementById('rcRouteCard');
    const routeStops = document.getElementById('rcRouteStops');
    const sepCard    = document.getElementById('rcSepCard');
    const sepList    = document.getElementById('rcSepList');

    routeCard.style.display = 'none';
    sepCard.style.display   = 'none';
    routeStops.innerHTML    = '';
    sepList.innerHTML       = '';

    if(isMerged){
        const rm = text.match(/FINAL ROUTE:\r?\n(.+)/);
        if(rm){
            routeCard.style.display = 'block';
            const parts = rm[1].split(' -> ');
            parts.forEach((part, idx) => {
                if(idx > 0){
                    const arr = document.createElement('span');
                    arr.className = 'rc-arrow'; arr.textContent = '\u2192';
                    routeStops.appendChild(arr);
                }
                const cleanName = part.replace(/\s*\(pickup\)|\s*\(drop\)/gi,'').trim();
                const chip = document.createElement('span');
                const isPickup  = /\(pickup\)/i.test(part);
                const isDrop    = /\(drop\)/i.test(part);
                chip.className  = 'rc-stop ' + (idx===0?'driver': isPickup?'pickup': isDrop?'drop':'transit');
                chip.textContent = (idx===0?'\ud83d\ude97 ': isPickup?'\ud83d\udccd ': isDrop?'\ud83c\udfc1 ':'')
                                 + cleanName;
                routeStops.appendChild(chip);
            });
        }
    } else {
        // Separate rides — C++ outputs:
        // "  Ride N: Driver=CITY | FROM -> TO (D km)"
        const sepRe = /Ride\s+(\d+):\s*Driver=([^|]+)\|\s*(.+?)\s*->\s*(.+?)\s*\((\d+)\s*km\)/gi;
        let m; let hasAny = false;
        while((m = sepRe.exec(text)) !== null){
            hasAny = true;
            const rideNum = m[1], driverCity = m[2].trim();
            const from = m[3].trim(), to = m[4].trim(), km = m[5];

            const row = document.createElement('div');
            row.className = 'rc-sep-ride';

            const head = document.createElement('div');
            head.className = 'rc-sep-head';
            head.innerHTML =
                '<span class="rc-ride-num">RIDE ' + rideNum + '</span>' +
                '<span class="rc-sep-driver">\ud83d\ude97 ' + driverCity + '</span>';

            const route = document.createElement('div');
            route.className = 'rc-sep-route';
            route.innerHTML =
                '<span class="rc-stop pickup">\ud83d\udccd ' + from + '</span>' +
                '<span class="rc-arrow">\u2192</span>' +
                '<span class="rc-stop drop">\ud83c\udfc1 ' + to + '</span>' +
                '<span style="font-size:10px;color:#3a5570;margin-left:auto">' + km + ' km</span>';

            row.appendChild(head);
            row.appendChild(route);
            sepList.appendChild(row);
        }
        if(hasAny) sepCard.style.display = 'block';
    }

    // ── 4. REJECTED RIDES
    const rejCard = document.getElementById('rcRejCard');
    const rejList = document.getElementById('rcRejList');
    rejCard.style.display = 'none';
    rejList.innerHTML = '';

    // Match: "  Ride: CITY -> CITY | Reason: TEXT"
    // (both capacity-full and invalid-route lines from C++)
    const rejRe = /Ride:\s*([^->|\n]+?)\s*->\s*([^|\n]+?)\s*\|\s*Reason:\s*([^\n]+)/gi;
    let rm2; let hasRej = false;
    while((rm2 = rejRe.exec(text)) !== null){
        hasRej = true;
        const from = rm2[1].trim(), to = rm2[2].trim(), reason = rm2[3].trim();
        const row = document.createElement('div');
        row.className = 'rc-rej-ride';
        row.innerHTML =
            '<span class="rc-rej-route">\u2715 ' + from + ' \u2192 ' + to + '</span>' +
            '<span class="rc-rej-reason">' + reason + '</span>';
        rejList.appendChild(row);
    }
    if(hasRej) rejCard.style.display = 'block';
}

function toggleRawOutput(){
    const pre = document.getElementById('output');
    const btn = document.getElementById('rcRawToggle');
    const open = pre.style.display !== 'none';
    pre.style.display = open ? 'none' : 'block';
    btn.textContent = open ? '\u2325 Show Raw Output' : '\u2325 Hide Raw Output';
    btn.classList.toggle('open', !open);
}

// ══════════════════════════════════════════════════
//  CANVAS DRAWING  — full layered renderer
// ══════════════════════════════════════════════════

// Returns canvas + context, resizing for DPR. Returns null if canvas not ready.
function _getCtx(){
    const canvas = document.getElementById('gCanvas');
    if(!canvas) return null;
    const dpr = window.devicePixelRatio || 1;
    const W = canvas.offsetWidth, H = canvas.offsetHeight;
    if(W === 0 || H === 0) return null;
    if(Math.round(canvas.width) !== Math.round(W*dpr) || Math.round(canvas.height) !== Math.round(H*dpr)){
        canvas.width  = W * dpr;
        canvas.height = H * dpr;
    }
    const ctx = canvas.getContext('2d');
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    return { ctx, W, H, canvas };
}

// Pixel coords of node i
function _nx(i, W){ return (NODE_POS[i] ? NODE_POS[i][0] : 0.5) * W; }
function _ny(i, H){ return (NODE_POS[i] ? NODE_POS[i][1] : 0.5) * H; }

function drawGraph(){
    const r = _getCtx();
    if(!r) return;
    const { ctx, W, H } = r;
    ctx.clearRect(0, 0, W, H);

    // ── LAYER 1: dim base edges
    for(const [u, v, w] of EDGES){
        if(u >= LOCATIONS.length || v >= LOCATIONS.length) continue;
        const x1=_nx(u,W), y1=_ny(u,H), x2=_nx(v,W), y2=_ny(v,H);
        const k1=u+'-'+v, k2=v+'-'+u;
        const isMerged  = hlMergedEdges.has(k1)||hlMergedEdges.has(k2);
        const isSep     = hlSepEdges.has(k1)||hlSepEdges.has(k2);
        const isHov     = hoveredNode>=0 && (u===hoveredNode||v===hoveredNode);

        ctx.save();
        ctx.beginPath();
        ctx.moveTo(x1,y1); ctx.lineTo(x2,y2);

        if(isMerged){
            ctx.strokeStyle = '#00f5a0';
            ctx.lineWidth   = 3.5;
            ctx.shadowColor = '#00f5a0';
            ctx.shadowBlur  = 14;
        } else if(isSep){
            ctx.strokeStyle = 'rgba(255,90,80,0.75)';
            ctx.lineWidth   = 2.5;
            ctx.shadowColor = '#ff5a50';
            ctx.shadowBlur  = 8;
        } else if(isHov){
            ctx.strokeStyle = 'rgba(56,182,255,0.45)';
            ctx.lineWidth   = 1.8;
            ctx.shadowColor = '#38b6ff';
            ctx.shadowBlur  = 6;
        } else {
            ctx.strokeStyle = 'rgba(255,255,255,0.06)';
            ctx.lineWidth   = 1;
            ctx.shadowBlur  = 0;
        }
        ctx.stroke();
        ctx.restore();

        // Weight labels
        if(showWeights){
            const mx=(x1+x2)/2, my=(y1+y2)/2;
            ctx.save();
            if(isMerged||isSep||isHov){
                const label = w+'km';
                ctx.font = 'bold 10px Segoe UI, sans-serif';
                ctx.textAlign = 'center';
                ctx.textBaseline = 'middle';
                const tw = ctx.measureText(label).width;
                // pill background
                ctx.fillStyle = 'rgba(6,12,24,0.88)';
                ctx.beginPath();
                if(ctx.roundRect){ ctx.roundRect(mx-tw/2-4, my-7, tw+8, 14, 3); }
                else { ctx.rect(mx-tw/2-4, my-7, tw+8, 14); }
                ctx.fill();
                ctx.fillStyle = isMerged?'#00f5a0' : isSep?'#ff6b6b' : '#38b6ff';
                ctx.fillText(label, mx, my);
            } else {
                ctx.font = '9px Segoe UI, sans-serif';
                ctx.textAlign = 'center';
                ctx.textBaseline = 'middle';
                ctx.fillStyle = 'rgba(255,255,255,0.13)';
                ctx.fillText(w, mx, my);
            }
            ctx.restore();
        }
    }

    // ── LAYER 2: animated path overlay (drawn in _animFrame, skip here if animating)
    // (animation draws on top by calling _drawAnimOverlay after this function returns)

    // ── LAYER 3: nodes
    for(let i = 0; i < LOCATIONS.length; i++){
        const x=_nx(i,W), y=_ny(i,H);
        const isDriver = i === hlDriverNode;
        const isPU     = hlPickups.includes(i);
        const isDR     = hlDrops.includes(i);
        const isHov    = i === hoveredNode;
        const isSpec   = isDriver||isPU||isDR||isHov;

        // Colour + radius per role
        let color  = 'rgba(56,182,255,0.35)';
        let radius = 6;
        if(isDriver)       { color = '#ffd166'; radius = 12; }
        else if(isPU&&isDR){ color = '#bb88ff'; radius = 10; }
        else if(isPU)      { color = '#38b6ff'; radius = 10; }
        else if(isDR)      { color = '#ff6b6b'; radius = 10; }
        if(isHov&&!isSpec) { color = '#38b6ff'; radius = 8; }

        // Outer glow ring
        if(isSpec){
            const grd = ctx.createRadialGradient(x,y,radius*0.4, x,y,radius+16);
            grd.addColorStop(0, color+'66');
            grd.addColorStop(1, 'transparent');
            ctx.beginPath();
            ctx.arc(x, y, radius+16, 0, Math.PI*2);
            ctx.fillStyle = grd;
            ctx.fill();
        }

        // Node circle fill
        ctx.beginPath();
        ctx.arc(x, y, radius, 0, Math.PI*2);
        ctx.fillStyle   = '#070e1c';
        ctx.shadowColor = color;
        ctx.shadowBlur  = isSpec ? 12 : 0;
        ctx.fill();
        ctx.shadowBlur = 0;

        // Node circle stroke
        ctx.strokeStyle = color;
        ctx.lineWidth   = isSpec ? 2.5 : 1.5;
        ctx.stroke();

        // Inner dot
        ctx.beginPath();
        ctx.arc(x, y, radius * 0.36, 0, Math.PI*2);
        ctx.fillStyle = color;
        ctx.fill();

        // Label
        const short = LOCATIONS[i].split(' ')[0];
        ctx.save();
        ctx.font          = isSpec ? 'bold 11px Segoe UI,sans-serif' : '9px Segoe UI,sans-serif';
        ctx.textAlign     = 'center';
        ctx.textBaseline  = 'top';
        ctx.fillStyle     = isSpec ? color : 'rgba(255,255,255,0.38)';
        ctx.shadowColor   = 'rgba(0,0,0,0.95)';
        ctx.shadowBlur    = 5;
        ctx.fillText(short, x, y + radius + 4);
        ctx.restore();

        // Emoji badges
        ctx.save();
        ctx.font = '12px serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        if(isDriver)        ctx.fillText('🚗', x, y - radius - 9);
        if(isPU&&!isDriver) ctx.fillText('📍', x - radius - 6, y - 6);
        if(isDR&&!isDriver) ctx.fillText('🏁', x + radius + 6, y - 6);
        ctx.restore();
    }

    // ── LAYER 4: Total route distance badge (bottom-right corner)
    // Value comes from C++ backend output — guaranteed to match console distance
    if(hlRouteTotalDist > 0){
        const isMergedNow = hlMergedEdges.size > 0;
        const label  = '\u2211 Route: ' + hlRouteTotalDist + ' km';
        const bColor = isMergedNow ? '#00f5a0' : '#ff6b6b';

        ctx.save();
        ctx.font         = 'bold 13px Segoe UI, sans-serif';
        ctx.textAlign    = 'right';
        ctx.textBaseline = 'bottom';

        const tw  = ctx.measureText(label).width;
        const bx  = W - 14;
        const by  = H - 14;
        const pad = 8;

        // Pill background with glow
        ctx.shadowColor = bColor;
        ctx.shadowBlur  = 12;
        ctx.fillStyle   = 'rgba(6,12,24,0.92)';
        ctx.beginPath();
        const _rx = bx - tw - pad * 2, _ry = by - 22, _rw = tw + pad * 2 + 2, _rh = 26, _rr = 6;
        if(ctx.roundRect){ ctx.roundRect(_rx, _ry, _rw, _rh, _rr); }
        else { ctx.rect(_rx, _ry, _rw, _rh); }
        ctx.fill();
        ctx.shadowBlur = 0;

        // Pill border
        ctx.strokeStyle = bColor;
        ctx.lineWidth   = 1.5;
        ctx.stroke();

        // Distance text
        ctx.fillStyle   = bColor;
        ctx.shadowColor = 'rgba(0,0,0,0.8)';
        ctx.shadowBlur  = 3;
        ctx.fillText(label, bx - pad + 2, by - 3);
        ctx.restore();
    }
}

// ══════════════════════════════════════════════════
//  PATH ANIMATION  — marches a glowing stroke along each edge
// ══════════════════════════════════════════════════

// Convert a Set of "u-v" edge keys into an ordered walk starting from hlDriverNode
function _orderEdgesFromDriver(edgeKeySet){
    if(edgeKeySet.length === 0) return [];

    // Build adjacency from the edge key set
    const adj = {};
    for(const key of edgeKeySet){
        const [a,b] = key.split('-').map(Number);
        (adj[a]=adj[a]||[]).push(b);
        (adj[b]=adj[b]||[]).push(a);
    }

    // BFS/walk from driver node (or any node if driver unknown)
    const start = (hlDriverNode >= 0 && adj[hlDriverNode]) ? hlDriverNode
                : parseInt(edgeKeySet[0].split('-')[0]);

    const visited = new Set();
    const ordered = [];
    let queue = [start];
    visited.add(start);

    while(queue.length){
        const cur = queue.shift();
        for(const nb of (adj[cur]||[])){
            const k1=cur+'-'+nb, k2=nb+'-'+cur;
            if(!visited.has(nb)){
                visited.add(nb);
                ordered.push({u:cur, v:nb});
                queue.push(nb);
            }
        }
    }
    return ordered.length ? ordered : [{u:start, v:parseInt(edgeKeySet[0].split('-')[1])}];
}

function _startPathAnimation(edgeKeySet, color){
    // Cancel any running animation
    if(_animRaf){ cancelAnimationFrame(_animRaf); _animRaf=null; }

    _animEdges   = _orderEdgesFromDriver(edgeKeySet);
    _animColor   = color;
    _animDoneIdx = 0;
    _animPhase   = 0;

    if(!_animEdges.length){ drawGraph(); return; }

    const SPEED = 0.045; // fraction of edge drawn per frame

    function frame(){
        drawGraph(); // base layer
        const gc = _getCtx();
        if(!gc){ _animRaf=null; return; }
        const {ctx,W,H} = gc;

        // Draw fully-completed edges first
        ctx.save();
        ctx.strokeStyle = _animColor;
        ctx.lineWidth   = 4;
        ctx.shadowColor = _animColor;
        ctx.shadowBlur  = 16;
        ctx.lineCap     = 'round';
        for(let i=0; i<_animDoneIdx; i++){
            const {u,v} = _animEdges[i];
            ctx.beginPath();
            ctx.moveTo(_nx(u,W),_ny(u,H));
            ctx.lineTo(_nx(v,W),_ny(v,H));
            ctx.stroke();
        }

        // Draw current in-progress edge up to _animPhase
        if(_animDoneIdx < _animEdges.length){
            const {u,v} = _animEdges[_animDoneIdx];
            const x1=_nx(u,W), y1=_ny(u,H);
            const x2=_nx(v,W), y2=_ny(v,H);
            const px = x1 + (x2-x1)*_animPhase;
            const py = y1 + (y2-y1)*_animPhase;

            ctx.beginPath();
            ctx.moveTo(x1,y1); ctx.lineTo(px,py);
            ctx.stroke();

            // Glowing head dot
            ctx.shadowBlur = 20;
            ctx.beginPath();
            ctx.arc(px, py, 5, 0, Math.PI*2);
            ctx.fillStyle = '#fff';
            ctx.shadowColor = _animColor;
            ctx.fill();
        }
        ctx.restore();

        // Advance
        _animPhase += SPEED;
        if(_animPhase >= 1){
            _animPhase = 0;
            _animDoneIdx++;
        }

        if(_animDoneIdx < _animEdges.length){
            _animRaf = requestAnimationFrame(frame);
        } else {
            _animRaf = null;
            drawGraph(); // final clean redraw
        }
    }

    _animRaf = requestAnimationFrame(frame);
}

// ══════════════════════════════════════════════════
//  CANVAS HOVER — show distance tooltip
// ══════════════════════════════════════════════════
function setupCanvasHover(){
    const canvas=document.getElementById('gCanvas');
    canvas.addEventListener('mousemove',e=>{
        const rect=canvas.getBoundingClientRect();
        const mx=(e.clientX-rect.left);
        const my=(e.clientY-rect.top);
        const W=canvas.offsetWidth, H=canvas.offsetHeight;

        let found=-1, foundDist=Infinity;
        for(let i=0;i<LOCATIONS.length;i++){
            const nx=(NODE_POS[i]?NODE_POS[i][0]:0.5)*W;
            const ny=(NODE_POS[i]?NODE_POS[i][1]:0.5)*H;
            const d=Math.hypot(mx-nx,my-ny);
            if(d<18&&d<foundDist){ found=i; foundDist=d; }
        }

        if(found!==hoveredNode){
            hoveredNode=found;
            drawGraph();
            if(found>=0){
                // Use precomputed DIST table — same values as C++ backend
                const distRow = DIST[found] || [];
                const nearby = distRow
                    .map((d,i)=>({i,d}))
                    .filter(x=>x.i!==found && x.d<Infinity)
                    .sort((a,b)=>a.d-b.d)
                    .slice(0,4)
                    .map(x=>LOCATIONS[x.i]+': '+x.d+'km')
                    .join(' | ');
                setStatus('\uD83D\uDCCD '+LOCATIONS[found]+' \u2192 '+nearby);
            } else {
                setStatus('Hover a node to see distances');
            }
        }
    });
    canvas.addEventListener('mouseleave',()=>{
        hoveredNode=-1; drawGraph();
        setStatus('Hover a node to see distances | Complete steps on the left to optimize');
    });
}

// ══════════════════════════════════════════════════
//  TOGGLE WEIGHT LABELS
// ══════════════════════════════════════════════════
function toggleWeights(){
    showWeights=!showWeights;
    const btn=document.getElementById('weightToggle');
    if(showWeights){
        btn.textContent='🔢 Weights ON'; btn.classList.add('active');
    } else {
        btn.textContent='🔢 Weights OFF'; btn.classList.remove('active');
    }
    drawGraph();
}

// ══════════════════════════════════════════════════
//  RESET VIEW
// ══════════════════════════════════════════════════
function resetView(){
    hlMergedEdges.clear(); hlSepEdges.clear();
    hlDriverNode=-1; hlPickups=[]; hlDrops=[];
    hlRouteTotalDist=-1;
    // Hide result cards
    const rc = document.getElementById('resultCards');
    if(rc) rc.style.display = 'none';
    drawGraph();
    setStatus('View reset \u00b7 Add rides and optimize to see routes');
    toast('View reset');
}

// ══════════════════════════════════════════════════
//  NODE MANAGER — Add city with user-defined connections
// ══════════════════════════════════════════════════

function toggleNodes(){
    const body = document.getElementById('nodeBody');
    const btn  = document.getElementById('nodeToggle');
    const open = body.style.display === 'block';
    body.style.display = open ? 'none' : 'block';
    btn.firstElementChild.textContent = open ? '\u2295 Manage City Nodes' : '\u2296 Manage City Nodes';
    if(!open) _refreshConnDropdowns();
}

// Keep all open conn-row <select>s in sync with current LOCATIONS list
function _refreshConnDropdowns(){
    document.querySelectorAll('.conn-row select').forEach(sel => {
        const prev = parseInt(sel.value);
        sel.innerHTML = '';
        LOCATIONS.forEach((name, i) => {
            const o = document.createElement('option');
            o.value = i; o.textContent = i + ': ' + name;
            if(i === prev) o.selected = true;
            sel.appendChild(o);
        });
    });
}

// Counter so each row gets a unique ID
let _connCounter = 0;

// Inject a new [city dropdown] [km input] [✕] row
function addConnectionRow(){
    const list = document.getElementById('nodeConnList');
    const cid  = _connCounter++;

    const row = document.createElement('div');
    row.className = 'conn-row';
    row.dataset.cid = cid;

    // City selector
    const sel = document.createElement('select');
    sel.id = 'conn-city-' + cid;
    LOCATIONS.forEach((name, i) => {
        const o = document.createElement('option');
        o.value = i; o.textContent = i + ': ' + name;
        sel.appendChild(o);
    });

    // Distance input
    const km = document.createElement('input');
    km.type        = 'number';
    km.id          = 'conn-km-' + cid;
    km.min         = '1';
    km.max         = '999';
    km.value       = '5';
    km.placeholder = 'km';

    // Remove button
    const rm = document.createElement('button');
    rm.className   = 'btn-conn-remove';
    rm.title       = 'Remove connection';
    rm.textContent = '\u2715';
    rm.onclick     = () => row.remove();

    row.appendChild(sel);
    row.appendChild(km);
    row.appendChild(rm);
    list.appendChild(row);
}

// Render existing-node list + refresh ride dropdowns
function renderNodeList(){
    const list = document.getElementById('nodeList');
    if(!list) return;
    list.innerHTML = '';
    LOCATIONS.forEach((name, i) => {
        const div = document.createElement('div');
        div.className = 'node-item';
        div.innerHTML =
            '<span class="node-dot"></span>' +
            '<span class="node-idx">' + i + '</span>' +
            '<span class="node-name">' + name + '</span>' +
            (i >= DEFAULT_LOCATIONS.length
                ? '<button class="btn-remove-node" onclick="removeNode(' + i + ')">\u2715</button>'
                : '');
        list.appendChild(div);
    });
    document.getElementById('nodeCount').textContent = LOCATIONS.length;
    // Refresh all ride selects so new/removed cities appear immediately
    document.querySelectorAll('.ride-row').forEach(row => {
        const id = row.dataset.rid;
        const pu = document.getElementById('pu-' + id);
        const dr = document.getElementById('dr-' + id);
        if(pu) fillSelect(pu);
        if(dr) fillSelect(dr);
    });
    _refreshConnDropdowns();
}

// Add a new city with user-specified connections
function addNode(){
    const inp  = document.getElementById('nodeNameInput');
    const name = inp.value.trim();

    if(!name){ toast('\u26a0 Enter a city name'); return; }
    if(name.length > 28){ toast('Name too long (max 28 chars)'); return; }
    if(LOCATIONS.includes(name)){ toast('"' + name + '" already exists'); return; }

    // Read connection rows
    const connRows  = document.querySelectorAll('.conn-row');
    const connections = [];
    let   connError   = '';

    connRows.forEach(row => {
        if(connError) return;
        const cid    = row.dataset.cid;
        const toNode = parseInt(document.getElementById('conn-city-' + cid).value);
        const km     = parseInt(document.getElementById('conn-km-'   + cid).value);

        if(isNaN(km) || km < 1 || km > 999){
            connError = 'Distance must be 1\u2013999 km'; return;
        }
        if(connections.some(c => c.to === toNode)){
            connError = 'Duplicate connection to ' + LOCATIONS[toNode]; return;
        }
        connections.push({ to: toNode, km });
    });

    if(connError){ toast('\u26a0 ' + connError); return; }

    // ── Commit node
    const idx = LOCATIONS.length;
    LOCATIONS.push(name);

    // Golden-angle spiral placement
    const angle = idx * 137.508 * Math.PI / 180;
    const r     = 0.18 + (idx % 4) * 0.06;
    const npx   = Math.min(0.9, Math.max(0.1, 0.5 + r * Math.cos(angle)));
    const npy   = Math.min(0.88, Math.max(0.1, 0.5 + r * Math.sin(angle)));
    NODE_POS.push([npx, npy]);

    // ── Commit edges
    if(connections.length > 0){
        for(const c of connections) EDGES.push([idx, c.to, c.km]);
    } else {
        // Fallback: auto-connect to 2 nearest by canvas position
        const nearest = [];
        for(let i = 0; i < idx; i++){
            const dx = npx - NODE_POS[i][0], dy = npy - NODE_POS[i][1];
            nearest.push([Math.hypot(dx, dy), i]);
        }
        nearest.sort((a,b) => a[0] - b[0]);
        const k = Math.min(2, nearest.length);
        for(let j = 0; j < k; j++)
            EDGES.push([idx, nearest[j][1], Math.round(4 + nearest[j][0] * 28)]);
    }

    // ── Rebuild
    precomputeAll();
    renderNodeList();
    drawGraph();

    // ── Reset form
    inp.value = '';
    document.getElementById('nodeConnList').innerHTML = '';
    _connCounter = 0;

    // ── Flash new node yellow briefly
    const prevDriver = hlDriverNode;
    hlDriverNode = idx;
    drawGraph();
    setTimeout(() => { hlDriverNode = assignedDriver >= 0 ? assignedDriver : prevDriver; drawGraph(); }, 1600);

    const connSummary = connections.length
        ? connections.map(c => LOCATIONS[c.to] + '(' + c.km + 'km)').join(', ')
        : 'auto-connected';
    toast('\u2705 Added: ' + name + ' [' + idx + '] \u2192 ' + connSummary);
    setStatus('City "' + name + '" added · Now appears in ride dropdowns and Dijkstra');
}

function removeNode(idx){
    if(idx < DEFAULT_LOCATIONS.length){ toast('Cannot remove base city nodes'); return; }
    const name = LOCATIONS[idx];
    LOCATIONS.splice(idx, 1);
    NODE_POS.splice(idx, 1);
    EDGES = EDGES
        .filter(([u,v]) => u !== idx && v !== idx)
        .map(([u,v,w]) => [u > idx ? u-1 : u, v > idx ? v-1 : v, w]);
    precomputeAll();
    renderNodeList();
    drawGraph();
    toast('Removed: ' + name);
}


// ══════════════════════════════════════════════════
//  COPY OUTPUT
// ══════════════════════════════════════════════════
function copyOutput(){
    const text=document.getElementById('output').textContent;
    if(!text) return;
    navigator.clipboard.writeText(text).then(()=>toast('Copied to clipboard!'));
}

// ══════════════════════════════════════════════════
//  STATUS BAR
// ══════════════════════════════════════════════════
function setStatus(msg){
    const bar=document.getElementById('statusBar');
    if(bar) bar.textContent=msg;
}

// ══════════════════════════════════════════════════
//  TOAST
// ══════════════════════════════════════════════════
let _toastTimer;
function toast(msg){
    const el=document.getElementById('toastEl');
    el.textContent=msg;
    el.classList.add('show');
    clearTimeout(_toastTimer);
    _toastTimer=setTimeout(()=>el.classList.remove('show'),2400);
}

// ══════════════════════════════════════════════════
//  INIT
// ══════════════════════════════════════════════════
window.addEventListener('resize',()=>{ requestAnimationFrame(drawGraph); });

document.addEventListener('DOMContentLoaded',()=>{

    // Vehicle cards
    document.querySelectorAll('.vcard').forEach(card=>{
        card.addEventListener('click',function(){ selectVehicle(this); });
    });

    // Add ride button
    document.getElementById('addRideBtn').addEventListener('click',addRide);

    // Run button
    document.getElementById('runBtn').addEventListener('click',run);

    // Node input Enter key
    document.getElementById('nodeNameInput').addEventListener('keydown',e=>{
        if(e.key==='Enter') addNode();
    });

    // Add node button
    document.getElementById('addNodeBtn').addEventListener('click',addNode);

    // Ride change → auto-assign driver immediately
    document.getElementById('rides').addEventListener('change',()=>{
        onRidesChanged();
    });

    // Init — precompute distance table first so D() is ready for all downstream calls
    precomputeAll();
    renderNodeList();
    addRide();
    addRide();

    // Small delay so canvas has final size
    setTimeout(()=>{ drawGraph(); setupCanvasHover(); },50);

    setStatus('Select vehicle \u2192 Add rides \u2192 Optimize (driver auto-assigned)');
});
