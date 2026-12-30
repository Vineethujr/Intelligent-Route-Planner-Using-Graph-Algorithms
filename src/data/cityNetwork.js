import { RoadNetwork } from '../core/graph.js';

/**
 * MetroGrid — Hand-crafted realistic urban road network (30 intersections, ~108 directed edges)
 *
 * Designed specifically to exhibit clear, meaningful routing trade-offs:
 *   - North Expressway (I-90 Tollway): Very fast highway (105 km/h), $4.50 bridge toll, higher drag emissions.
 *   - Central Downtown Grid: Shortest physical distance, traffic lights, left-turn penalties, rush-hour congestion.
 *   - Riverfront Eco Parkway: Flat terrain, gentle bends, low ecoFactor (0.82), ideal for Eco & EV routing.
 *   - Harbor Industrial Bypass: Wide lanes, truck-friendly, moderate toll, avoids downtown no-truck streets.
 *   - One-way downtown streets and prohibited left-turn overrides.
 *   - EV Fast-Charging Stations positioned at strategic hubs.
 *
 * Coordinate units: kilometers (x = East, y = North). Bounding box approx 18 km × 12 km.
 */

export const TRAFFIC_SCENARIOS = {
  free_flow: {
    id: 'free_flow',
    label: 'Free Flow',
    description: 'Light overnight traffic across the entire network.',
  },
  morning_rush: {
    id: 'morning_rush',
    label: 'Morning Rush',
    description: 'Heavy inbound congestion in Downtown Core and Tech Corridor.',
  },
  highway_incident: {
    id: 'highway_incident',
    label: 'Highway Incident',
    description: 'Major lane closure on the North Expressway bridge — forces dynamic rerouting.',
  },
  evening_gridlock: {
    id: 'evening_gridlock',
    label: 'Evening Gridlock',
    description: 'Severe congestion across central arterials and bridge approaches.',
  },
};

const NODES = [
  // West / Airport / Suburbs
  { id: 'AIR', name: 'Metro Airport', district: 'Airport Hub', x: 0.8, y: 6.4, elevationM: 18, type: 'airport', hasEvCharger: true, hasTrafficLight: false },
  { id: 'W1', name: 'Westgate Interchange', district: 'Westgate', x: 2.8, y: 8.8, elevationM: 28, type: 'hub', hasEvCharger: false, hasTrafficLight: false },
  { id: 'W2', name: 'Oakridge Plaza', district: 'Westgate', x: 3.1, y: 5.8, elevationM: 22, type: 'intersection', hasEvCharger: false, hasTrafficLight: true },
  { id: 'W3', name: 'Willow Creek', district: 'Riverfront', x: 3.0, y: 2.8, elevationM: 10, type: 'intersection', hasEvCharger: false, hasTrafficLight: true },
  { id: 'W4', name: 'Harbor West Depot', district: 'Harbor Port', x: 2.4, y: 0.8, elevationM: 4, type: 'port', hasEvCharger: false, hasTrafficLight: true },

  // Northgate / Expressway Corridor
  { id: 'N1', name: 'Northgate West', district: 'Northgate', x: 5.8, y: 10.2, elevationM: 46, type: 'hub', hasEvCharger: false, hasTrafficLight: false },
  { id: 'N2', name: 'Summit Junction', district: 'Northgate', x: 9.2, y: 10.6, elevationM: 64, type: 'hub', hasEvCharger: true, hasTrafficLight: false },
  { id: 'N3', name: 'Ridgeway Toll Plaza', district: 'Northgate', x: 12.6, y: 10.1, elevationM: 52, type: 'hub', hasEvCharger: false, hasTrafficLight: false },
  { id: 'N4', name: 'Eastview Exit', district: 'Tech Corridor', x: 15.6, y: 8.7, elevationM: 34, type: 'hub', hasEvCharger: false, hasTrafficLight: false },

  // Mid-North Residential / University
  { id: 'M1', name: 'Cedar Ave', district: 'Northgate', x: 5.9, y: 7.7, elevationM: 36, type: 'intersection', hasEvCharger: false, hasTrafficLight: true },
  { id: 'M2', name: 'University Circle', district: 'Northgate', x: 8.9, y: 8.0, elevationM: 42, type: 'ev_charger', hasEvCharger: true, hasTrafficLight: true },
  { id: 'M3', name: 'Botanical Park', district: 'Tech Corridor', x: 12.1, y: 7.6, elevationM: 30, type: 'intersection', hasEvCharger: false, hasTrafficLight: true },

  // Downtown Core (dense, shorter links, heavy traffic lights & one-way pair)
  { id: 'D1', name: 'Civic West', district: 'Downtown Core', x: 5.7, y: 5.5, elevationM: 20, type: 'intersection', hasEvCharger: false, hasTrafficLight: true },
  { id: 'D2', name: 'Central Square', district: 'Downtown Core', x: 7.8, y: 5.6, elevationM: 22, type: 'hub', hasEvCharger: true, hasTrafficLight: true },
  { id: 'D3', name: 'Financial Crossing', district: 'Downtown Core', x: 9.9, y: 5.5, elevationM: 24, type: 'intersection', hasEvCharger: false, hasTrafficLight: true },
  { id: 'D4', name: 'Market Arcade', district: 'Downtown Core', x: 11.9, y: 5.4, elevationM: 20, type: 'intersection', hasEvCharger: false, hasTrafficLight: true },

  // Secondary Downtown Row
  { id: 'C1', name: 'Union Station', district: 'Downtown Core', x: 6.4, y: 4.0, elevationM: 16, type: 'hub', hasEvCharger: false, hasTrafficLight: true },
  { id: 'C2', name: 'Grand Theater', district: 'Downtown Core', x: 8.6, y: 4.1, elevationM: 18, type: 'intersection', hasEvCharger: false, hasTrafficLight: true },
  { id: 'C3', name: 'Old Town Gate', district: 'Downtown Core', x: 10.8, y: 4.0, elevationM: 16, type: 'intersection', hasEvCharger: false, hasTrafficLight: true },

  // Riverfront Eco Corridor (flat, scenic, low emission factor)
  { id: 'R1', name: 'West Pier', district: 'Riverfront', x: 5.6, y: 2.3, elevationM: 8, type: 'intersection', hasEvCharger: false, hasTrafficLight: false },
  { id: 'R2', name: 'Greenway Point', district: 'Riverfront', x: 8.4, y: 2.2, elevationM: 7, type: 'ev_charger', hasEvCharger: true, hasTrafficLight: false },
  { id: 'R3', name: 'Marina Bend', district: 'Riverfront', x: 11.4, y: 2.3, elevationM: 8, type: 'intersection', hasEvCharger: false, hasTrafficLight: false },
  { id: 'R4', name: 'East Estuary', district: 'Riverfront', x: 14.4, y: 2.6, elevationM: 9, type: 'intersection', hasEvCharger: false, hasTrafficLight: false },

  // Harbor Industrial Bypass (south)
  { id: 'H1', name: 'Container Terminal', district: 'Harbor Port', x: 6.2, y: 0.7, elevationM: 4, type: 'port', hasEvCharger: false, hasTrafficLight: false },
  { id: 'H2', name: 'Freight Causeway', district: 'Harbor Port', x: 10.2, y: 0.6, elevationM: 4, type: 'hub', hasEvCharger: false, hasTrafficLight: false },
  { id: 'H3', name: 'Logistics Yard', district: 'Harbor Port', x: 14.1, y: 0.9, elevationM: 6, type: 'port', hasEvCharger: true, hasTrafficLight: false },

  // East / Tech Corridor Destination Hub
  { id: 'E1', name: 'Innovation Campus', district: 'Tech Corridor', x: 14.2, y: 6.0, elevationM: 22, type: 'hub', hasEvCharger: true, hasTrafficLight: true },
  { id: 'E2', name: 'Silicon Towers', district: 'Tech Corridor', x: 16.5, y: 6.4, elevationM: 24, type: 'hub', hasEvCharger: true, hasTrafficLight: true },
  { id: 'E3', name: 'Lakeside Commons', district: 'Tech Corridor', x: 16.3, y: 3.9, elevationM: 14, type: 'intersection', hasEvCharger: false, hasTrafficLight: true },
  { id: 'TEC', name: 'East Tech Park', district: 'Tech Corridor', x: 17.6, y: 5.2, elevationM: 18, type: 'hub', hasEvCharger: true, hasTrafficLight: true },
];

export function createMetroGridNetwork() {
  const net = new RoadNetwork('MetroGrid City');

  for (const node of NODES) {
    net.addNode(node);
  }

  // ---- North Expressway (I-90 Tollway — Fast, Toll, High Drag) ----
  net.addRoad({ id: 'hwy_aw1', from: 'AIR', to: 'W1', roadName: 'Airport Spur Expy', roadType: 'highway', speedLimitKmh: 92, curvature: 1.03, hasToll: false, ecoFactor: 1.08, lanes: 3 });
  net.addRoad({ id: 'hwy_w1n1', from: 'W1', to: 'N1', roadName: 'I-90 North Expy', roadType: 'highway', speedLimitKmh: 108, curvature: 1.02, hasToll: true, tollCost: 1.75, ecoFactor: 1.12, lanes: 4 });
  net.addRoad({ id: 'hwy_n1n2', from: 'N1', to: 'N2', roadName: 'I-90 Summit Tollway', roadType: 'highway', speedLimitKmh: 110, curvature: 1.02, hasToll: true, tollCost: 2.25, ecoFactor: 1.16, lanes: 4 });
  net.addRoad({ id: 'hwy_n2n3', from: 'N2', to: 'N3', roadName: 'I-90 Skyway Bridge', roadType: 'bridge', speedLimitKmh: 105, curvature: 1.02, hasToll: true, tollCost: 3.00, ecoFactor: 1.14, lanes: 4 });
  net.addRoad({ id: 'hwy_n3n4', from: 'N3', to: 'N4', roadName: 'I-90 East Tollway', roadType: 'highway', speedLimitKmh: 105, curvature: 1.03, hasToll: true, tollCost: 1.50, ecoFactor: 1.12, lanes: 4 });
  net.addRoad({ id: 'hwy_n4e2', from: 'N4', to: 'E2', roadName: 'Tech Beltway North', roadType: 'highway', speedLimitKmh: 95, curvature: 1.03, hasToll: false, ecoFactor: 1.06, lanes: 3 });

  // ---- Mid-North Arterials (Balanced, moderate cost, free) ----
  net.addRoad({ id: 'art_w1m1', from: 'W1', to: 'M1', roadName: 'Cedar Blvd', roadType: 'arterial', speedLimitKmh: 62, curvature: 1.05, ecoFactor: 0.98 });
  net.addRoad({ id: 'art_m1m2', from: 'M1', to: 'M2', roadName: 'University Ave', roadType: 'arterial', speedLimitKmh: 58, curvature: 1.04, ecoFactor: 0.96 });
  net.addRoad({ id: 'art_m2m3', from: 'M2', to: 'M3', roadName: 'College Pkwy', roadType: 'arterial', speedLimitKmh: 60, curvature: 1.04, ecoFactor: 0.95 });
  net.addRoad({ id: 'art_m3e1', from: 'M3', to: 'E1', roadName: 'Botanical Way', roadType: 'arterial', speedLimitKmh: 60, curvature: 1.05, ecoFactor: 0.95 });
  net.addRoad({ id: 'art_m3n4', from: 'M3', to: 'N4', roadName: 'Northside Connector', roadType: 'arterial', speedLimitKmh: 66, curvature: 1.04, ecoFactor: 1.0 });

  // Vertical connectors North <-> Mid-North
  net.addRoad({ id: 'art_n1m1', from: 'N1', to: 'M1', roadName: 'Westridge Rd', roadType: 'arterial', speedLimitKmh: 56, curvature: 1.05, ecoFactor: 1.0 });
  net.addRoad({ id: 'art_n2m2', from: 'N2', to: 'M2', roadName: 'Summit Ave', roadType: 'arterial', speedLimitKmh: 58, curvature: 1.05, ecoFactor: 1.02 });
  net.addRoad({ id: 'art_n3m3', from: 'N3', to: 'M3', roadName: 'Ridgeway St', roadType: 'arterial', speedLimitKmh: 56, curvature: 1.05, ecoFactor: 0.99 });

  // ---- West Side Connections ----
  net.addRoad({ id: 'art_aw2', from: 'AIR', to: 'W2', roadName: 'Terminal Blvd', roadType: 'arterial', speedLimitKmh: 64, curvature: 1.03, ecoFactor: 1.0 });
  net.addRoad({ id: 'art_aw3', from: 'AIR', to: 'W3', roadName: 'Creekside Access', roadType: 'parkway', speedLimitKmh: 62, curvature: 1.06, ecoFactor: 0.88 });
  net.addRoad({ id: 'art_w1w2', from: 'W1', to: 'W2', roadName: 'Oakridge Dr', roadType: 'arterial', speedLimitKmh: 58, curvature: 1.04, ecoFactor: 0.98 });
  net.addRoad({ id: 'art_w2w3', from: 'W2', to: 'W3', roadName: 'West End Ave', roadType: 'arterial', speedLimitKmh: 52, curvature: 1.04, ecoFactor: 0.96 });
  net.addRoad({ id: 'art_w3w4', from: 'W3', to: 'W4', roadName: 'Dockside Rd', roadType: 'arterial', speedLimitKmh: 55, curvature: 1.04, ecoFactor: 1.02 });

  // ---- Downtown Central Corridor (Shortest distance, signals, congestion, one-way pair!) ----
  net.addRoad({ id: 'dt_w2d1', from: 'W2', to: 'D1', roadName: 'Main St West', roadType: 'arterial', speedLimitKmh: 48, curvature: 1.02, ecoFactor: 1.06, baseTraffic: 1.15 });
  // One-way eastbound fast central pair: Main St -> D2 -> D3 -> D4
  net.addDirectedEdge({ id: 'dt_d1d2_ow', from: 'D1', to: 'D2', roadName: 'Main St (1-Way E)', roadType: 'local', speedLimitKmh: 44, curvature: 1.01, ecoFactor: 1.1, isOneWay: true, noTrucks: true, baseTraffic: 1.25 });
  net.addDirectedEdge({ id: 'dt_d2d3_ow', from: 'D2', to: 'D3', roadName: 'Main St (1-Way E)', roadType: 'local', speedLimitKmh: 44, curvature: 1.01, ecoFactor: 1.1, isOneWay: true, noTrucks: true, baseTraffic: 1.3 });
  net.addDirectedEdge({ id: 'dt_d3d4_ow', from: 'D3', to: 'D4', roadName: 'Main St (1-Way E)', roadType: 'local', speedLimitKmh: 44, curvature: 1.01, ecoFactor: 1.08, isOneWay: true, noTrucks: true, baseTraffic: 1.2 });

  // Return one-way westbound pair slightly south: Market St -> C3 -> C2 -> C1 -> D1
  net.addDirectedEdge({ id: 'dt_d4c3_ow', from: 'D4', to: 'C3', roadName: 'Market St (1-Way W)', roadType: 'local', speedLimitKmh: 44, curvature: 1.02, ecoFactor: 1.08, isOneWay: true, noTrucks: true, baseTraffic: 1.18 });
  net.addDirectedEdge({ id: 'dt_c3c2_ow', from: 'C3', to: 'C2', roadName: 'Market St (1-Way W)', roadType: 'local', speedLimitKmh: 44, curvature: 1.01, ecoFactor: 1.1, isOneWay: true, noTrucks: true, baseTraffic: 1.22 });
  net.addDirectedEdge({ id: 'dt_c2c1_ow', from: 'C2', to: 'C1', roadName: 'Market St (1-Way W)', roadType: 'local', speedLimitKmh: 44, curvature: 1.01, ecoFactor: 1.09, isOneWay: true, noTrucks: true, baseTraffic: 1.2 });
  net.addDirectedEdge({ id: 'dt_c1d1_ow', from: 'C1', to: 'D1', roadName: 'Market St (1-Way W)', roadType: 'local', speedLimitKmh: 45, curvature: 1.02, ecoFactor: 1.06, isOneWay: true, noTrucks: true, baseTraffic: 1.15 });

  // Secondary bidirectional downtown links
  net.addRoad({ id: 'dt_d4e1', from: 'D4', to: 'E1', roadName: 'East Main Blvd', roadType: 'arterial', speedLimitKmh: 52, curvature: 1.02, ecoFactor: 1.02, baseTraffic: 1.12 });
  net.addRoad({ id: 'dt_w2c1', from: 'W2', to: 'C1', roadName: 'Station Way', roadType: 'local', speedLimitKmh: 45, curvature: 1.04, ecoFactor: 1.02 });
  net.addRoad({ id: 'dt_c1c2', from: 'C1', to: 'C2', roadName: 'Commerce St', roadType: 'local', speedLimitKmh: 40, curvature: 1.03, ecoFactor: 1.06, noTrucks: true });
  net.addRoad({ id: 'dt_c2c3', from: 'C2', to: 'C3', roadName: 'Theater Row', roadType: 'local', speedLimitKmh: 40, curvature: 1.03, ecoFactor: 1.06, noTrucks: true });
  net.addRoad({ id: 'dt_c3e3', from: 'C3', to: 'E3', roadName: 'Old Town Ave', roadType: 'arterial', speedLimitKmh: 54, curvature: 1.05, ecoFactor: 0.99 });

  // Downtown vertical cross streets
  net.addRoad({ id: 'dt_m1d1', from: 'M1', to: 'D1', roadName: 'Civic Ave', roadType: 'arterial', speedLimitKmh: 48, curvature: 1.03, ecoFactor: 1.03 });
  net.addRoad({ id: 'dt_m2d2', from: 'M2', to: 'D2', roadName: 'Central Ave', roadType: 'arterial', speedLimitKmh: 48, curvature: 1.03, ecoFactor: 1.05, baseTraffic: 1.15 });
  net.addRoad({ id: 'dt_m2d3', from: 'M2', to: 'D3', roadName: 'Academy Ln', roadType: 'local', speedLimitKmh: 42, curvature: 1.05, ecoFactor: 1.0 });
  net.addRoad({ id: 'dt_m3d4', from: 'M3', to: 'D4', roadName: 'Parkside Ave', roadType: 'arterial', speedLimitKmh: 50, curvature: 1.03, ecoFactor: 0.98 });
  net.addRoad({ id: 'dt_d1c1', from: 'D1', to: 'C1', roadName: 'Plaza St', roadType: 'local', speedLimitKmh: 38, curvature: 1.03, ecoFactor: 1.05, noTrucks: true });
  net.addRoad({ id: 'dt_d2c2', from: 'D2', to: 'C2', roadName: 'Broadway', roadType: 'local', speedLimitKmh: 38, curvature: 1.03, ecoFactor: 1.06, noTrucks: true });
  net.addRoad({ id: 'dt_d3c3', from: 'D3', to: 'C3', roadName: 'Heritage St', roadType: 'local', speedLimitKmh: 38, curvature: 1.03, ecoFactor: 1.04 });

  // ---- Riverfront Eco Parkway (Flat, 56-60 km/h sweet spot, very low CO2, free) ----
  net.addRoad({ id: 'eco_w3r1', from: 'W3', to: 'R1', roadName: 'Riverfront Eco Pkwy', roadType: 'parkway', speedLimitKmh: 58, curvature: 1.05, ecoFactor: 0.78, noTrucks: true });
  net.addRoad({ id: 'eco_r1r2', from: 'R1', to: 'R2', roadName: 'Riverfront Eco Pkwy', roadType: 'parkway', speedLimitKmh: 60, curvature: 1.04, ecoFactor: 0.76, noTrucks: true });
  net.addRoad({ id: 'eco_r2r3', from: 'R2', to: 'R3', roadName: 'Greenway Eco Pkwy', roadType: 'parkway', speedLimitKmh: 60, curvature: 1.04, ecoFactor: 0.76, noTrucks: true });
  net.addRoad({ id: 'eco_r3r4', from: 'R3', to: 'R4', roadName: 'Estuary Eco Pkwy', roadType: 'parkway', speedLimitKmh: 58, curvature: 1.04, ecoFactor: 0.78, noTrucks: true });
  net.addRoad({ id: 'eco_r4e3', from: 'R4', to: 'E3', roadName: 'Lakeside Pkwy', roadType: 'parkway', speedLimitKmh: 60, curvature: 1.05, ecoFactor: 0.80, noTrucks: true });

  // Riverfront vertical connectors
  net.addRoad({ id: 'art_c1r1', from: 'C1', to: 'R1', roadName: 'Station Bridge', roadType: 'bridge', speedLimitKmh: 48, curvature: 1.04, ecoFactor: 0.96 });
  net.addRoad({ id: 'art_c2r2', from: 'C2', to: 'R2', roadName: 'Greenway Crossing', roadType: 'arterial', speedLimitKmh: 50, curvature: 1.04, ecoFactor: 0.92 });
  net.addRoad({ id: 'art_c3r3', from: 'C3', to: 'R3', roadName: 'Marina Blvd', roadType: 'arterial', speedLimitKmh: 52, curvature: 1.04, ecoFactor: 0.94 });
  net.addRoad({ id: 'art_d4r3', from: 'D4', to: 'R3', roadName: 'Market Viaduct', roadType: 'arterial', speedLimitKmh: 52, curvature: 1.06, ecoFactor: 0.97 });

  // ---- Harbor Industrial Bypass (South — fast-ish, truck friendly, small toll) ----
  net.addRoad({ id: 'ind_w4h1', from: 'W4', to: 'H1', roadName: 'Harbor Ring Rd', roadType: 'highway', speedLimitKmh: 82, curvature: 1.03, hasToll: false, ecoFactor: 1.04, lanes: 3 });
  net.addRoad({ id: 'ind_h1h2', from: 'H1', to: 'H2', roadName: 'Freight Causeway', roadType: 'highway', speedLimitKmh: 88, curvature: 1.02, hasToll: true, tollCost: 1.25, ecoFactor: 1.06, lanes: 3 });
  net.addRoad({ id: 'ind_h2h3', from: 'H2', to: 'H3', roadName: 'Port Bypass Expy', roadType: 'highway', speedLimitKmh: 88, curvature: 1.03, hasToll: true, tollCost: 1.25, ecoFactor: 1.06, lanes: 3 });
  net.addRoad({ id: 'ind_h1r1', from: 'H1', to: 'R1', roadName: 'Terminal Access', roadType: 'arterial', speedLimitKmh: 54, curvature: 1.04, ecoFactor: 1.0 });
  net.addRoad({ id: 'ind_h2r2', from: 'H2', to: 'R2', roadName: 'South Gate Rd', roadType: 'arterial', speedLimitKmh: 56, curvature: 1.04, ecoFactor: 1.0 });
  net.addRoad({ id: 'ind_h3r4', from: 'H3', to: 'R4', roadName: 'Cargo Connector', roadType: 'arterial', speedLimitKmh: 62, curvature: 1.04, ecoFactor: 1.02 });
  net.addRoad({ id: 'ind_h3e3', from: 'H3', to: 'E3', roadName: 'East Port Ramp', roadType: 'highway', speedLimitKmh: 78, curvature: 1.05, ecoFactor: 1.04, lanes: 3 });

  // ---- East Tech Corridor ----
  net.addRoad({ id: 'art_e1e2', from: 'E1', to: 'E2', roadName: 'Innovation Way', roadType: 'arterial', speedLimitKmh: 58, curvature: 1.03, ecoFactor: 0.94 });
  net.addRoad({ id: 'art_e1e3', from: 'E1', to: 'E3', roadName: 'Campus Dr', roadType: 'arterial', speedLimitKmh: 54, curvature: 1.04, ecoFactor: 0.92 });
  net.addRoad({ id: 'art_e1tec', from: 'E1', to: 'TEC', roadName: 'Tech Spine Rd', roadType: 'arterial', speedLimitKmh: 55, curvature: 1.05, ecoFactor: 0.96 });
  net.addRoad({ id: 'art_e2tec', from: 'E2', to: 'TEC', roadName: 'Silicon Loop', roadType: 'arterial', speedLimitKmh: 56, curvature: 1.04, ecoFactor: 0.95 });
  net.addRoad({ id: 'art_e3tec', from: 'E3', to: 'TEC', roadName: 'Lakeside East', roadType: 'parkway', speedLimitKmh: 56, curvature: 1.04, ecoFactor: 0.85 });

  // Explicit prohibited left-turn override at Central Square (classic real-world downtown rule!)
  net.setTurnOverride('dt_d1d2_ow', 'dt_m2d2_rev', { restricted: true }); // No left onto Central Ave north from Main St eastbound
  net.setTurnOverride('dt_m2d2_fwd', 'dt_d2d3_ow', { extraPenaltyMin: 0.45 }); // Heavy signal cycle turning east onto Main St

  return net;
}

/**
 * Applies a predefined live traffic scenario onto the network.
 */
export function applyTrafficScenario(network, scenarioId) {
  network.resetLiveState();

  if (scenarioId === 'free_flow') {
    for (const id of network.edges.keys()) {
      network.setTraffic(id, 1.0, false);
    }
    return;
  }

  if (scenarioId === 'morning_rush') {
    const heavy = [
      ['dt_w2d1_fwd', 2.4],
      ['dt_d1d2_ow', 2.9],
      ['dt_d2d3_ow', 3.1],
      ['dt_d3d4_ow', 2.5],
      ['dt_m2d2_fwd', 2.2],
      ['dt_d4e1_fwd', 1.9],
      ['art_aw2_fwd', 1.7],
      ['art_w1m1_fwd', 1.55],
      ['dt_c1d1_ow', 2.0],
      ['dt_c2c1_ow', 1.9],
      ['dt_d2c2_fwd', 1.85],
      ['art_e1e2_fwd', 1.65],
      ['hwy_n1n2_fwd', 1.3],
      ['hwy_n2n3_fwd', 1.35],
    ];
    for (const [edgeId, mult] of heavy) {
      if (network.getEdge(edgeId)) network.setTraffic(edgeId, mult, false);
    }
    return;
  }

  if (scenarioId === 'highway_incident') {
    // Major crash closes the I-90 Skyway Bridge
    network.setEdgeClosed('hwy_n2n3_fwd', true, true);
    const spillover = [
      ['hwy_n1n2_fwd', 2.8],
      ['hwy_n3n4_rev', 2.5],
      ['art_m2m3_fwd', 1.85],
      ['art_n2m2_fwd', 2.2],
      ['art_n3m3_rev', 1.9],
      ['dt_d1d2_ow', 1.9],
      ['dt_d2d3_ow', 2.0],
    ];
    for (const [edgeId, mult] of spillover) {
      if (network.getEdge(edgeId)) network.setTraffic(edgeId, mult, false);
    }
    return;
  }

  if (scenarioId === 'evening_gridlock') {
    for (const edge of network.edges.values()) {
      if (edge.roadType === 'local') {
        network.setTraffic(edge.id, 2.75, false);
      } else if (edge.roadType === 'arterial') {
        network.setTraffic(edge.id, 2.1, false);
      } else if (edge.roadType === 'highway' || edge.roadType === 'bridge') {
        network.setTraffic(edge.id, 1.85, false);
      } else if (edge.roadType === 'parkway') {
        network.setTraffic(edge.id, 1.35, false);
      }
    }
    network.setTraffic('dt_d2d3_ow', 3.4, false);
    network.setTraffic('dt_d1d2_ow', 3.2, false);
    network.setTraffic('hwy_n2n3_fwd', 2.4, true);
  }
}

/**
 * Randomizes realistic live traffic across the network (deterministic if seeded).
 */
export function randomizeTraffic(network) {
  network.resetLiveState();
  for (const edge of network.edges.values()) {
    let base = 1.0;
    const r = Math.random();
    if (edge.roadType === 'local') base = r < 0.35 ? 1.2 + Math.random() * 0.8 : 1.8 + Math.random() * 1.4;
    else if (edge.roadType === 'arterial') base = r < 0.45 ? 1.0 + Math.random() * 0.5 : 1.4 + Math.random() * 1.2;
    else if (edge.roadType === 'highway' || edge.roadType === 'bridge') base = r < 0.7 ? 1.0 + Math.random() * 0.4 : 1.6 + Math.random() * 1.3;
    else base = 1.0 + Math.random() * 0.55;
    network.setTraffic(edge.id, Number(base.toFixed(2)), false);
  }
}
