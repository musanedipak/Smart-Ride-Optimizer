// ride.cpp — SMART RIDE OPTIMIZER (DSAA PROJECT)
// Algorithms: Dijkstra (shortest path) + Greedy Permutation (merge optimizer)
// Input:  lines of "pickup drop", last line = vehicle capacity
// Output: structured text parsed by Script.js / renderResultCards()

#include <iostream>
#include <sstream>
#include <vector>
#include <string>
#include <set>
#include <algorithm>
#include <climits>
#include <queue>
#include <numeric>
#include <iomanip>
#include <cmath>
using namespace std;

const int N = 10;

// Pune city nodes — must match Script.js DEFAULT_LOCATIONS exactly
const string CITY[N] = {
    "Shivajinagar", "Kothrud",       "Hadapsar",  "Hinjewadi",
    "Viman Nagar",  "Swargate",      "Aundh",     "Koregaon Park",
    "Wakad",        "Katraj"
};

vector<pair<int,int>> graph[N];

void addEdge(int u, int v, int w){
    graph[u].push_back({v, w});
    graph[v].push_back({u, w});
}

// ─────────────────────────────────────────────────────
//  ALL-PAIRS DIJKSTRA  (mirrors Script.js precomputeAll)
// ─────────────────────────────────────────────────────
int DIST[N][N];
int PREV_NODE[N][N];

void dijkstra(int src){
    for(int i = 0; i < N; i++){ DIST[src][i] = INT_MAX; PREV_NODE[src][i] = -1; }
    priority_queue<pair<int,int>, vector<pair<int,int>>, greater<pair<int,int>>> pq;
    DIST[src][src] = 0;
    pq.push({0, src});
    while(!pq.empty()){
        int d = pq.top().first;
        int u = pq.top().second;
        pq.pop();
        if(d > DIST[src][u]) continue;
        for(int ei = 0; ei < (int)graph[u].size(); ei++){
            int v = graph[u][ei].first;
            int w = graph[u][ei].second;
            if(DIST[src][u] + w < DIST[src][v]){
                DIST[src][v] = DIST[src][u] + w;
                PREV_NODE[src][v] = u;
                pq.push(make_pair(DIST[src][v], v));
            }
        }
    }
}

void precompute(){ for(int i = 0; i < N; i++) dijkstra(i); }

int D(int a, int b){ return DIST[a][b]; }

vector<int> getPath(int s, int t){
    vector<int> path;
    for(int cur = t; cur != -1; cur = PREV_NODE[s][cur]) path.push_back(cur);
    reverse(path.begin(), path.end());
    if(path.empty() || path[0] != s) return {};
    return path;
}

// ─────────────────────────────────────────────────────
//  ROUTE SIMILARITY  (Jaccard on edge-sets)
// ─────────────────────────────────────────────────────
double similarity(vector<int> A, vector<int> B){
    set<pair<int,int>> s1, s2;
    for(int i = 0; i+1 < (int)A.size(); i++) s1.insert({min(A[i],A[i+1]), max(A[i],A[i+1])});
    for(int i = 0; i+1 < (int)B.size(); i++) s2.insert({min(B[i],B[i+1]), max(B[i],B[i+1])});
    int common = 0;
    for(auto& e : s1) if(s2.count(e)) common++;
    int minSz = min((int)s1.size(), (int)s2.size());
    if(minSz == 0) return 0;
    return (double)common / minSz * 100.0;
}

// ─────────────────────────────────────────────────────
//  AUTO DRIVER SELECTION
// ─────────────────────────────────────────────────────
// Shared driver: minimise total distance to all pickups
int bestDriverForMerge(vector<pair<int,int>>& rides){
    int best = -1, bestCost = INT_MAX;
    for(int d = 0; d < N; d++){
        int cost = 0;
        for(auto& r : rides) cost += D(d, r.first);
        if(cost < bestCost){ bestCost = cost; best = d; }
    }
    return best;
}

// Per-ride nearest driver
int nearestDriver(int pickup){
    int best = -1, bestD = INT_MAX;
    for(int i = 0; i < N; i++){
        if(D(i, pickup) < bestD){ bestD = D(i, pickup); best = i; }
    }
    return best;
}

// ─────────────────────────────────────────────────────
//  GREEDY MERGE  (permutation search, capacity-aware)
// ─────────────────────────────────────────────────────
struct Stop { int node, type, ride; }; // type: 0=pickup 1=drop

struct MergeResult { int cost; vector<Stop> order; bool valid; };

MergeResult mergeRides(int driver, vector<pair<int,int>>& rides, int cap){
    vector<Stop> stops;
    for(int i = 0; i < (int)rides.size(); i++){
        stops.push_back({rides[i].first,  0, i});
        stops.push_back({rides[i].second, 1, i});
    }
    vector<int> perm(stops.size());
    iota(perm.begin(), perm.end(), 0);

    int best = INT_MAX;
    vector<Stop> bestOrder;

    do {
        // Pickup-before-drop constraint
        vector<int> pu(rides.size(), -1), dr(rides.size(), -1);
        for(int i = 0; i < (int)perm.size(); i++){
            if(stops[perm[i]].type == 0) pu[stops[perm[i]].ride] = i;
            else                          dr[stops[perm[i]].ride] = i;
        }
        bool ok = true;
        for(int i = 0; i < (int)rides.size(); i++) if(pu[i] >= dr[i]){ ok=false; break; }
        if(!ok) continue;

        // Capacity constraint
        int inCar = 0;
        for(int i = 0; i < (int)perm.size(); i++){
            inCar += (stops[perm[i]].type == 0) ? 1 : -1;
            if(inCar > cap){ ok=false; break; }
        }
        if(!ok) continue;

        // Total route cost
        int cost = D(driver, stops[perm[0]].node);
        for(int i = 0; i+1 < (int)perm.size(); i++)
            cost += D(stops[perm[i]].node, stops[perm[i+1]].node);

        if(cost < best){
            best = cost;
            bestOrder.clear();
            for(int i : perm) bestOrder.push_back(stops[i]);
        }
    } while(next_permutation(perm.begin(), perm.end()));

    if(best == INT_MAX) return {0, {}, false};
    return {best, bestOrder, true};
}

// ─────────────────────────────────────────────────────
//  MAIN
// ─────────────────────────────────────────────────────
int main(){
    ios::sync_with_stdio(false);
    cin.tie(nullptr);

    // Build graph — identical edge weights to Script.js DEFAULT_EDGES
    addEdge(0,1,7);  addEdge(0,3,5);  addEdge(0,5,4);  addEdge(0,7,5);  addEdge(0,6,8);
    addEdge(1,4,12); addEdge(1,5,10); addEdge(1,8,9);  addEdge(1,6,6);
    addEdge(2,8,8);  addEdge(2,9,15); addEdge(2,7,6);  addEdge(2,5,8);  addEdge(2,4,11);
    addEdge(3,6,9);  addEdge(3,8,5);
    addEdge(4,7,7);  addEdge(4,5,6);
    addEdge(5,9,9);  addEdge(5,7,7);
    addEdge(6,8,3);
    // Note: addEdge(3,8,5) already added above — do NOT duplicate as addEdge(8,3,5)

    precompute();

    // ── READ INPUT ──────────────────────────────────────────
    // Format: "p d\np d\n...\ncap\n"
    vector<pair<int,int>> rides, rejected, capacityRejected;
    int cap = 4;
    string line;
    vector<string> lines;
    while(getline(cin, line)) if(!line.empty()) lines.push_back(line);

    // Last line = capacity (single integer 1-20)
    if(!lines.empty()){
        istringstream iss(lines.back());
        int v; string extra;
        if((iss >> v) && v >= 1 && v <= 20 && !(iss >> extra)){
            cap = v; lines.pop_back();
        }
    }

    // Parse rides — capacity gate
    int seatsUsed = 0;
    for(auto& ln : lines){
        istringstream iss(ln);
        int a, b;
        if(iss >> a >> b){
            if(a < 0 || a >= N || b < 0 || b >= N) continue;
            if(a == b){
                rejected.push_back({a, b});           // same pickup & drop
            } else if(seatsUsed + 1 > cap){
                capacityRejected.push_back({a, b});   // vehicle full
            } else {
                rides.push_back({a, b});
                seatsUsed++;
            }
        }
    }

    // ── HEADER ──────────────────────────────────────────────
    cout << "==============================\n";
    cout << " SMART RIDE OPTIMIZER\n";
    cout << "==============================\n\n";

    string vLabel = (cap <= 2) ? "Bike (2 seats)" : (cap <= 4) ? "Car (4 seats)" : "Van (7 seats)";
    cout << "VEHICLE  : " << vLabel  << "\n";
    cout << "CAPACITY : " << cap     << " seats\n\n";

    // ── VALID RIDES ──────────────────────────────────────────
    cout << "VALID RIDES:\n";
    if(rides.empty()) cout << "  (none)\n";
    for(int i = 0; i < (int)rides.size(); i++)
        cout << "  Ride " << i+1 << ": " << CITY[rides[i].first]
             << " -> " << CITY[rides[i].second] << "\n";

    // ── INVALID (same src/dst) ───────────────────────────────
    if(!rejected.empty()){
        cout << "\nREJECTED RIDES (invalid route):\n";
        for(auto& r : rejected)
            cout << "  Ride: " << CITY[r.first] << " -> " << CITY[r.second]
                 << " | Reason: Invalid Route (pickup == drop)\n";
    }

    // ── CAPACITY FULL ────────────────────────────────────────
    if(!capacityRejected.empty()){
        cout << "\nREJECTED RIDES (capacity full):\n";
        for(auto& r : capacityRejected)
            cout << "  Ride: " << CITY[r.first] << " -> " << CITY[r.second]
                 << " | Reason: Capacity Full\n";
    }

    if(rides.empty()){
        cout << "\nNo valid rides to process.\n";
        return 0;
    }

    cout << "\n------------------------------\n\n";

    // ── INDIVIDUAL COST ──────────────────────────────────────
    int individualCost = 0;
    vector<int> indivDrivers;
    for(auto& r : rides){
        int d = nearestDriver(r.first);
        indivDrivers.push_back(d);
        individualCost += D(d, r.first) + D(r.first, r.second);
    }

    // ── BEST SHARED DRIVER + MERGE ───────────────────────────
    int bestDriver = bestDriverForMerge(rides);
    MergeResult mg = mergeRides(bestDriver, rides, cap);

    // ── ROUTE SIMILARITY ─────────────────────────────────────
    double sim = 100.0; // single ride = always "merged"
    if(rides.size() >= 2){
        sim = similarity(
            getPath(rides[0].first, rides[0].second),
            getPath(rides[1].first, rides[1].second)
        );
    }

    // ── DISTANCE ANALYSIS ────────────────────────────────────
    cout << "DISTANCE ANALYSIS:\n";
    cout << "  Individual total : " << individualCost << " km\n";
    cout << "  Merged total     : " << (mg.valid ? to_string(mg.cost) : "N/A") << " km\n";
    cout << "  Route similarity : " << fixed << setprecision(0) << sim << "%\n";
    cout << "  Capacity         : " << cap << " seats\n\n";

    // ── DECISION  (40% threshold, merged cost <= individual) ─
    bool doMerge = mg.valid &&
                   (rides.size() == 1 ||
                    (sim >= 40.0 && mg.cost <= individualCost));

    if(doMerge){
        // ── MERGED OUTPUT ────────────────────────────────────
        cout << "STATUS: MERGED\n";
        cout << "AUTO DRIVER: " << CITY[bestDriver] << "\n";
        if(individualCost > mg.cost)
            cout << "SAVINGS: " << individualCost - mg.cost << " km saved\n";

        // One-line route after "FINAL ROUTE:" — parsed by parseAndHighlight()
        cout << "\nFINAL ROUTE:\n";
        cout << CITY[bestDriver];
        for(auto& s : mg.order)
            cout << " -> " << CITY[s.node]
                 << " (" << (s.type == 0 ? "pickup" : "drop") << ")";
        cout << "\n";

        // Human-readable step-by-step
        cout << "\nROUTE DETAIL:\n";
        int cur = bestDriver;
        for(auto& s : mg.order){
            cout << "  [" << (s.type==0?"PICKUP":"DROP  ")
                 << " Ride " << s.ride+1 << "] "
                 << CITY[cur] << " -> " << CITY[s.node]
                 << "  (" << D(cur, s.node) << " km)\n";
            cur = s.node;
        }

    } else {
        // ── NOT MERGED OUTPUT ────────────────────────────────
        cout << "STATUS: NOT MERGED\n";
        cout << "REASON: ";
        if(rides.size() == 1)
            cout << "Single ride — no merge needed\n";
        else if(!mg.valid)
            cout << "No valid ordering fits " << cap << " seat(s)\n";
        else if(sim < 40.0)
            cout << "Route similarity too low ("
                 << fixed << setprecision(0) << sim << "% < 40%)\n";
        else
            cout << "Merged cost (" << mg.cost << " km) >= individual ("
                 << individualCost << " km)\n";

        cout << "\nINDIVIDUAL ROUTES:\n";
        for(int i = 0; i < (int)rides.size(); i++){
            // Machine-parseable line (matches renderResultCards regex):
            // "  Ride N: Driver=CITY | FROM -> TO (D km)"
            cout << "  Ride " << i+1 << ": Driver=" << CITY[indivDrivers[i]]
                 << " | " << CITY[rides[i].first]
                 << " -> " << CITY[rides[i].second]
                 << " (" << D(rides[i].first, rides[i].second) << " km)\n";
            // Human-readable detail
            cout << "    Driver : " << CITY[indivDrivers[i]]
                 << " -> " << CITY[rides[i].first]
                 << "  (" << D(indivDrivers[i], rides[i].first) << " km to pickup)\n";
            cout << "    Ride   : " << CITY[rides[i].first]
                 << " -> " << CITY[rides[i].second]
                 << "  (" << D(rides[i].first, rides[i].second) << " km)\n";
        }
    }

    cout << "\n==============================\n";
    return 0;
}
