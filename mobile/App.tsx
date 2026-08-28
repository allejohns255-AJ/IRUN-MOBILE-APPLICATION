import { StatusBar } from 'expo-status-bar';
import * as Location from 'expo-location';
import { useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Animated,
  Easing,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { SafeAreaProvider, SafeAreaView } from 'react-native-safe-area-context';
import MapView, { Marker, Polyline } from 'react-native-maps';
import { valhallaRoute, valhallaTrace, LatLng } from './src/valhalla';
import {
  API_URL,
  apiGet,
  apiPost,
  apiHealth,
  registerMe,
  connectSocket,
  disconnectSocket,
  emitRunnerUpdate,
  emitRunnerLeave,
  FeedPost,
  Group,
  RouteInfo,
  NearbyRunner,
  LiveRunner,
  Profile,
  ProfileData,
} from './src/api';
import Svg, {
  Circle,
  Defs,
  Line,
  LinearGradient,
  Path,
  Polygon,
  Rect,
  Stop,
} from 'react-native-svg';
import { latLngToCell, cellToLatLng, cellToBoundary, gridDisk } from 'h3-js';

const T = {
  bg: '#07080F',
  sf: '#0C1220',
  lime: '#B4FF00',
  limeDim: 'rgba(180,255,0,.1)',
  limeB: 'rgba(180,255,0,.22)',
  red: '#FF4757',
  blue: '#4FA8FF',
  ora: '#FF8C42',
  pur: '#9B7FE8',
  txt: '#FFFFFF',
  soft: 'rgba(255,255,255,.7)',
  mut: 'rgba(255,255,255,.38)',
  brd: 'rgba(255,255,255,.06)',
};

type Screen = 'home' | 'discover' | 'run' | 'groups' | 'profile';

type ConnState = 'connecting' | 'online' | 'offline';

interface AiRoute {
  routeName?: string;
  distance?: number;
  difficulty?: string;
  estimatedTime?: string;
  terrain?: string;
  safetyScore?: number;
  description?: string;
  tips?: string[];
  elevationGain?: number;
  highlights?: string[];
  error?: string;
}

function fmtTime(s: number): string {
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sc = s % 60;
  return h > 0
    ? `${h}:${String(m).padStart(2, '0')}:${String(sc).padStart(2, '0')}`
    : `${String(m).padStart(2, '0')}:${String(sc).padStart(2, '0')}`;
}

function calcPace(secs: number, dist: number): string {
  if (secs > 0 && dist > 0.05) {
    const p = secs / 60 / dist;
    return `${Math.floor(p)}:${String(Math.round((p % 1) * 60)).padStart(2, '0')}`;
  }
  return '--:--';
}

function haversine(a: { latitude: number; longitude: number }, b: { latitude: number; longitude: number }): number {
  const R = 6371000;
  const toRad = (d: number) => (d * Math.PI) / 180;
  const dLat = toRad(b.latitude - a.latitude);
  const dLon = toRad(b.longitude - a.longitude);
  const s = Math.sin(dLat / 2) ** 2 + Math.cos(toRad(a.latitude)) * Math.cos(toRad(b.latitude)) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(s));
}

function paceFromSpeed(speed: number): string {
  const p = 16.6667 / speed;
  return `${Math.floor(p)}:${String(Math.round((p % 1) * 60)).padStart(2, '0')}`;
}

function Pill({ text, color }: { text: string; color: string }) {
  return (
    <View style={{ paddingHorizontal: 10, paddingVertical: 3, borderRadius: 100, backgroundColor: `${color}18`, borderWidth: 1, borderColor: `${color}40` }}>
      <Text style={{ color, fontSize: 11, fontWeight: '600', letterSpacing: 0.4, textAlign: 'center' }}>{text}</Text>
    </View>
  );
}

function Ava({ emoji, size = 40, bg = '#1A2035' }: { emoji: string; size?: number; bg?: string }) {
  return (
    <View style={{ width: size, height: size, borderRadius: size / 2, backgroundColor: bg, alignItems: 'center', justifyContent: 'center' }}>
      <Text style={{ fontSize: size * 0.48 }}>{emoji}</Text>
    </View>
  );
}

function StatBox({ val, unit, label, color = T.lime }: { val: string; unit?: string; label: string; color?: string }) {
  return (
    <View style={{ flex: 1, backgroundColor: T.sf, borderRadius: 14, paddingVertical: 13, paddingHorizontal: 8, borderWidth: 1, borderColor: T.brd, alignItems: 'center' }}>
      <Text style={{ fontFamily: 'sans-serif-condensed', fontSize: 24, fontWeight: '900', color, lineHeight: 26 }}>
        {val}
        {unit ? <Text style={{ fontSize: 13, fontWeight: '700' }}>{unit}</Text> : null}
      </Text>
      <Text style={{ color: T.mut, fontSize: 10, marginTop: 3, letterSpacing: 0.5 }}>{label}</Text>
    </View>
  );
}

function AppHeader() {
  return (
    <View style={{ paddingHorizontal: 20, paddingVertical: 10, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', borderBottomWidth: 1, borderBottomColor: T.brd }}>
      <Text style={{ fontFamily: 'sans-serif-condensed', fontSize: 24, fontWeight: '900', color: T.lime, letterSpacing: 2 }}>
        i<Text style={{ color: T.txt }}>RUN</Text>
      </Text>
      <View style={{ flexDirection: 'row', gap: 14 }}>
        <Text style={{ fontSize: 17, color: T.mut }}>🔔</Text>
        <Text style={{ fontSize: 17, color: T.mut }}>✉</Text>
      </View>
    </View>
  );
}

function BottomNav({ screen, onNav }: { screen: Screen; onNav: (s: Screen) => void }) {
  const tabs: { id: Screen; l: string; ic: string; main?: boolean }[] = [
    { id: 'home', l: 'Home', ic: '⌂' },
    { id: 'discover', l: 'Explore', ic: '◎' },
    { id: 'run', l: '', ic: '▶', main: true },
    { id: 'groups', l: 'Groups', ic: '⬡' },
    { id: 'profile', l: 'Profile', ic: '◯' },
  ];
  return (
    <View style={{ height: 64, backgroundColor: 'rgba(7,8,15,.96)', borderTopWidth: 1, borderTopColor: T.brd, flexDirection: 'row', alignItems: 'center', paddingHorizontal: 8 }}>
      {tabs.map((tab) => (
        <Pressable
          key={tab.id}
          style={{ flex: 1, height: '100%', alignItems: 'center', justifyContent: 'center', gap: 3 }}
          onPress={() => onNav(tab.id)}
        >
          {tab.main ? (
            <View style={{
              width: 52, height: 52, borderRadius: 26, marginTop: -16,
              backgroundColor: screen === 'run' ? T.lime : '#9BD80A',
              alignItems: 'center', justifyContent: 'center',
              shadowColor: T.lime, shadowOpacity: screen === 'run' ? 0.9 : 0.35, shadowRadius: 14, shadowOffset: { width: 0, height: 4 },
              elevation: 8,
            }}>
              <Text style={{ fontSize: 22 }}>🏃</Text>
            </View>
          ) : (
            <>
              <Text style={{ fontSize: 17, color: screen === tab.id ? T.lime : T.mut }}>{tab.ic}</Text>
              <Text style={{ fontSize: 10, color: screen === tab.id ? T.lime : T.mut, fontWeight: screen === tab.id ? '700' : '400' }}>{tab.l}</Text>
            </>
          )}
        </Pressable>
      ))}
    </View>
  );
}

function HomeScreen({ feed, profile, onToggleLike, onStartRun }: { feed: FeedPost[]; profile: Profile; onToggleLike: (id: number) => void; onStartRun: () => void }) {
  return (
    <ScrollView style={{ flex: 1 }} contentContainerStyle={{ paddingTop: 8, paddingBottom: 24 }}>
      <View style={{ paddingHorizontal: 20, paddingBottom: 16 }}>
        <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: 14 }}>
          <View>
            <Text style={{ color: T.mut, fontSize: 13, marginBottom: 2 }}>Good morning,</Text>
            <Text style={{ fontFamily: 'sans-serif-condensed', fontSize: 32, fontWeight: '900', color: T.txt, lineHeight: 36 }}>
              {profile.name.split(' ')[0]} <Text style={{ color: T.lime }}>🏃</Text>
            </Text>
          </View>
          <View>
            <Ava emoji="🏃‍♂️" size={46} bg="#212D42" />
            <View style={{ position: 'absolute', bottom: 2, right: 2, width: 12, height: 12, borderRadius: 6, backgroundColor: T.lime, borderWidth: 2, borderColor: T.bg }} />
          </View>
        </View>
        <View style={{ backgroundColor: T.limeDim, borderWidth: 1, borderColor: T.limeB, borderRadius: 14, padding: 12, flexDirection: 'row', alignItems: 'center', gap: 10 }}>
          <Text style={{ fontSize: 22 }}>🔥</Text>
          <View>
            <Text style={{ color: T.lime, fontWeight: '700', fontSize: 14 }}>{profile.streak}-Day Streak!</Text>
            <Text style={{ color: T.mut, fontSize: 12 }}>Run today to keep the streak alive</Text>
          </View>
        </View>
      </View>

      <View style={{ paddingHorizontal: 20, flexDirection: 'row', gap: 8, marginBottom: 18 }}>
        <StatBox val={String(Math.round(profile.total_km))} unit="km" label="TOTAL DIST" />
        <StatBox val={String(profile.runs)} label="RUNS" color={T.blue} />
        <StatBox val={String(profile.streak)} unit="d" label="STREAK" color={T.ora} />
      </View>

      <View style={{ paddingHorizontal: 20, marginBottom: 20 }}>
        <Pressable
          onPress={onStartRun}
          style={({ pressed }) => [{
            height: 62, borderRadius: 18, backgroundColor: '#9BD80A', flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 12,
            shadowColor: T.lime, shadowOpacity: 0.4, shadowRadius: 16, shadowOffset: { width: 0, height: 0 }, elevation: 10,
          }, pressed && { transform: [{ scale: 0.96 }] }]}
        >
          <Text style={{ fontSize: 22 }}>▶</Text>
          <Text style={{ fontFamily: 'sans-serif-condensed', fontSize: 24, fontWeight: '900', color: '#000', letterSpacing: 1 }}>START A RUN</Text>
          <Text style={{ color: 'rgba(0,0,0,.45)', fontSize: 16 }}>→</Text>
        </Pressable>
      </View>

      <View style={{ paddingHorizontal: 20 }}>
        <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12 }}>
          <Text style={{ fontFamily: 'sans-serif-condensed', fontSize: 20, fontWeight: '900', color: T.txt }}>ACTIVITY FEED</Text>
          <Pressable><Text style={{ color: T.lime, fontSize: 13, fontWeight: '600' }}>See all</Text></Pressable>
        </View>
        {feed.map((post) => (
          <View key={post.id} style={{ backgroundColor: T.sf, borderRadius: 20, padding: 16, marginBottom: 12, borderWidth: 1, borderColor: T.brd }}>
            <View style={{ flexDirection: 'row', gap: 10, marginBottom: 10, alignItems: 'flex-start' }}>
              <Ava emoji="👤" size={38} bg={`hsl(${post.id * 80},40%,17%)`} />
              <View style={{ flex: 1 }}>
                <Text style={{ color: T.txt, fontWeight: '600', fontSize: 14 }}>{post.user}</Text>
                <Text style={{ color: T.mut, fontSize: 12 }}>{post.handle} · {post.time}</Text>
              </View>
              <Pressable style={{ backgroundColor: T.limeDim, borderWidth: 1, borderColor: T.limeB, borderRadius: 10, paddingHorizontal: 10, paddingVertical: 4 }}>
                <Text style={{ color: T.lime, fontSize: 12, fontWeight: '600' }}>Follow</Text>
              </Pressable>
            </View>
            <Text style={{ color: T.soft, fontSize: 14, lineHeight: 21, marginBottom: 10 }}>{post.txt}</Text>
            <View style={{ flexDirection: 'row', gap: 6, marginBottom: 12 }}>
              {([[post.km, 'km', T.lime], [post.pace, '/km', T.blue], [`${post.elev}m`, 'elev', T.ora]] as [string, string, string][]).map(([v, u, c]) => (
                <View key={u} style={{ flex: 1, backgroundColor: T.bg, borderRadius: 9, paddingVertical: 7, paddingHorizontal: 6, alignItems: 'center' }}>
                  <Text style={{ fontFamily: 'sans-serif-condensed', fontSize: 17, fontWeight: '800', color: c }}>{v}</Text>
                  <Text style={{ color: T.mut, fontSize: 9, marginTop: 2 }}>{u.toUpperCase()}</Text>
                </View>
              ))}
            </View>
            <View style={{ flexDirection: 'row', gap: 8 }}>
              <Pressable
                onPress={() => onToggleLike(post.id)}
                style={({ pressed }) => [{
                  flex: 1, paddingVertical: 7, borderRadius: 10, alignItems: 'center', justifyContent: 'center',
                  backgroundColor: post.liked ? T.limeDim : 'transparent',
                  borderWidth: 1, borderColor: post.liked ? T.limeB : T.brd,
                }, pressed && { transform: [{ scale: 0.95 }] }]}
              >
                <Text style={{ color: post.liked ? T.lime : T.mut, fontSize: 13, fontWeight: '600' }}>{post.liked ? '♥' : '♡'} {post.likes}</Text>
              </Pressable>
              <Pressable style={{ flex: 1, paddingVertical: 7, borderRadius: 10, alignItems: 'center', justifyContent: 'center', borderWidth: 1, borderColor: T.brd }}>
                <Text style={{ color: T.mut, fontSize: 13 }}>💬 {post.comments}</Text>
              </Pressable>
              <Pressable style={{ paddingVertical: 7, paddingHorizontal: 12, borderRadius: 10, alignItems: 'center', justifyContent: 'center', borderWidth: 1, borderColor: T.brd }}>
                <Text style={{ color: T.mut, fontSize: 13 }}>↗</Text>
              </Pressable>
            </View>
          </View>
        ))}
      </View>
    </ScrollView>
  );
}

const MAP_PTS: [number, number][] = [[0.08, 0.82], [0.18, 0.62], [0.32, 0.52], [0.48, 0.4], [0.6, 0.3], [0.7, 0.42], [0.8, 0.5], [0.85, 0.33], [0.92, 0.18]];

const DEST: LatLng = [-6.7547, 39.2602];
const USER_LOC: LatLng = [-6.7924, 39.2083];

function RealMap({ current, snapped, route, dest }: { current: LatLng | null; snapped: LatLng[]; route: LatLng[]; dest: LatLng }) {
  const mapRef = useRef<MapView>(null);
  useEffect(() => {
    if (current) {
      mapRef.current?.animateToRegion(
        { latitude: current[0], longitude: current[1], latitudeDelta: 0.012, longitudeDelta: 0.012 },
        800
      );
    }
  }, [current]);
  return (
    <MapView
      ref={mapRef}
      style={{ flex: 1 }}
      initialRegion={{ latitude: -6.7924, longitude: 39.2083, latitudeDelta: 0.05, longitudeDelta: 0.05 }}
      mapType="standard"
      toolbarEnabled={false}
    >
      {route.length > 1 && (
        <Polyline
          coordinates={route.map(([latitude, longitude]) => ({ latitude, longitude }))}
          strokeColor={T.lime}
          strokeWidth={4}
          lineCap="round"
        />
      )}
      {snapped.length > 1 && (
        <Polyline
          coordinates={snapped.map(([latitude, longitude]) => ({ latitude, longitude }))}
          strokeColor={T.blue}
          strokeWidth={3}
        />
      )}
      {current && (
        <Marker coordinate={{ latitude: current[0], longitude: current[1] }}>
          <View style={{ width: 26, height: 26, borderRadius: 13, backgroundColor: T.lime, borderWidth: 2, borderColor: '#000', alignItems: 'center', justifyContent: 'center' }}>
            <Text style={{ fontSize: 12 }}>🏃</Text>
          </View>
        </Marker>
      )}
      <Marker coordinate={{ latitude: dest[0], longitude: dest[1] }} pinColor={T.red} />
    </MapView>
  );
}

function RunMap({ running }: { running: boolean }) {
  const [t, setT] = useState(0);
  useEffect(() => {
    if (!running) return;
    const id = setInterval(() => setT((v) => (v + 0.005) % 1), 40);
    return () => clearInterval(id);
  }, [running]);

  const blocks = useMemo(() => {
    const b: { x: number; y: number; w: number; h: number }[] = [];
    for (let r = 0; r < 4; r++) for (let c = 0; c < 6; c++) {
      if (Math.random() > 0.42) b.push({ x: c * 58 + 6, y: r * 52 + 6, w: 43 + Math.random() * 10, h: 36 + Math.random() * 8 });
    }
    return b;
  }, []);

  const rp = MAP_PTS.map(([x, y]) => [x * 350, y * 220]);
  const polyline = rp.map((p) => p.join(',')).join(' ');
  const idx = Math.min(Math.floor(t * (rp.length - 1)), rp.length - 2);
  const fr = t * (rp.length - 1) - idx;
  const rx = rp[idx][0] + (rp[idx + 1][0] - rp[idx][0]) * fr;
  const ry = rp[idx][1] + (rp[idx + 1][1] - rp[idx][1]) * fr;

  return (
    <Svg width="100%" height="100%" viewBox="0 0 350 220">
      <Rect x={0} y={0} width={350} height={220} fill="#0D1525" />
      {Array.from({ length: 13 }).map((_, i) => (
        <Line key={`v${i}`} x1={i * 28} y1={0} x2={i * 28} y2={220} stroke="rgba(255,255,255,.04)" strokeWidth={1} />
      ))}
      {Array.from({ length: 8 }).map((_, i) => (
        <Line key={`h${i}`} x1={0} y1={i * 28} x2={350} y2={i * 28} stroke="rgba(255,255,255,.04)" strokeWidth={1} />
      ))}
      {blocks.map((b, i) => (
        <Rect key={i} x={b.x} y={b.y} width={b.w} height={b.h} fill="rgba(255,255,255,.025)" />
      ))}
      <Path d={`M${polyline}`} fill="none" stroke={`${T.lime}55`} strokeWidth={7} strokeLinejoin="round" strokeLinecap="round" />
      <Path d={`M${polyline}`} fill="none" stroke={T.lime} strokeWidth={2.5} strokeLinejoin="round" strokeLinecap="round" />
      <Circle cx={rx} cy={ry} r={18} fill={`${T.lime}18`} />
      <Circle cx={rx} cy={ry} r={7} fill={T.lime} />
      <Circle cx={rx} cy={ry} r={3} fill="#000" />
      <Circle cx={rp[0][0]} cy={rp[0][1]} r={5} fill={T.blue} />
      <Circle cx={rp[rp.length - 1][0]} cy={rp[rp.length - 1][1]} r={5} fill={T.red} />
    </Svg>
  );
}

function Nav3D({ running }: { running: boolean }) {
  const [off, setOff] = useState(0);
  useEffect(() => {
    if (!running) return;
    const id = setInterval(() => setOff((v) => (v + 2) % 30), 40);
    return () => clearInterval(id);
  }, [running]);

  return (
    <View style={{ flex: 1, backgroundColor: '#0A1025', position: 'relative', overflow: 'hidden' }}>
      <Svg width="100%" height="100%" viewBox="0 0 350 220" style={StyleSheet.absoluteFill}>
        <Defs>
          <LinearGradient id="sky" x1="0" y1="0" x2="0" y2="1">
            <Stop offset="0" stopColor="#080E24" />
            <Stop offset="1" stopColor="#142050" />
          </LinearGradient>
        </Defs>
        <Rect x={0} y={0} width={350} height={92} fill="url(#sky)" />
        <Rect x={0} y={92} width={350} height={128} fill="#0D1830" />
        <Polygon points="95,220 255,220 200,92 150,92" fill="rgba(25,38,68,.45)" />
        <Line x1={95} y1={220} x2={150} y2={92} stroke={`${T.lime}35`} strokeWidth={2} />
        <Line x1={255} y1={220} x2={200} y2={92} stroke={`${T.lime}35`} strokeWidth={2} />
        {Array.from({ length: 4 }).map((_, i) => {
          const y = 100 + ((i * 30 + off * 4) % 105);
          return <Rect key={i} x={170} y={y} width={10} height={16} rx={3} fill={`${T.lime}55`} />;
        })}
      </Svg>
      <Text style={{ position: 'absolute', bottom: 70, left: '50%', marginLeft: -11, fontSize: 22 }}>🏃</Text>
      <View style={{ position: 'absolute', top: 10, left: 10, backgroundColor: 'rgba(7,8,15,.8)', borderRadius: 12, paddingHorizontal: 12, paddingVertical: 7, borderWidth: 1, borderColor: T.limeB }}>
        <Text style={{ color: T.lime, fontFamily: 'sans-serif-condensed', fontSize: 17, fontWeight: '800' }}>↑ STRAIGHT</Text>
        <Text style={{ color: T.mut, fontSize: 10 }}>Coastal Loop</Text>
      </View>
      <View style={{ position: 'absolute', top: 10, right: 10, backgroundColor: 'rgba(7,8,15,.8)', borderRadius: 12, paddingHorizontal: 12, paddingVertical: 7, borderWidth: 1, borderColor: T.brd, alignItems: 'flex-end' }}>
        <Text style={{ color: T.blue, fontFamily: 'sans-serif-condensed', fontSize: 16, fontWeight: '800' }}>1.8 km</Text>
        <Text style={{ color: T.mut, fontSize: 10 }}>REMAINING</Text>
      </View>
      <View style={{ position: 'absolute', top: 0, left: 0, right: 0, alignItems: 'center' }}>
        <Text style={{ color: T.mut, fontSize: 9, letterSpacing: 2.5, paddingTop: 34 }}>3D NAVIGATION MODE</Text>
      </View>
    </View>
  );
}

function RunScreen({ target, profileName, onShareRun }: { target: LatLng | null; profileName: string; onShareRun: (km: number, pace: string) => void }) {
  const [running, setRunning] = useState(false);
  const [paused, setPaused] = useState(false);
  const [secs, setSecs] = useState(0);
  const [dist, setDist] = useState(0);
  const [runMode, setRunMode] = useState<'map' | 'live' | 'nav3d'>('map');
  const [runDone, setRunDone] = useState(false);
  const [gps, setGps] = useState<'off' | 'searching' | 'on' | 'denied'>('off');
  const [livePace, setLivePace] = useState<string | null>(null);
  const [current, setCurrent] = useState<LatLng | null>(null);
  const [snapped, setSnapped] = useState<LatLng[]>([]);
  const [route, setRoute] = useState<LatLng[]>([]);
  const dest = target ?? DEST;
  const subRef = useRef<Location.LocationSubscription | null>(null);
  const lastRef = useRef<{ latitude: number; longitude: number } | null>(null);
  const trackRef = useRef<LatLng[]>([]);
  const lastEmitRef = useRef(0);

  useEffect(() => {
    return () => {
      emitRunnerLeave();
      subRef.current?.remove();
      subRef.current = null;
    };
  }, []);

  useEffect(() => {
    if (!running) return;
    const id = setInterval(() => {
      setSecs((s) => s + 1);
      if (gps !== 'on') setDist((d) => d + 0.00105 + Math.random() * 0.0005);
    }, 1000);
    return () => clearInterval(id);
  }, [running, gps]);

  useEffect(() => {
    return () => {
      subRef.current?.remove();
      subRef.current = null;
    };
  }, []);

  const startGps = async () => {
    setGps('searching');
    try {
      const { status } = await Location.requestForegroundPermissionsAsync();
      if (status !== 'granted') {
        setGps('denied');
        return;
      }
      const sub = await Location.watchPositionAsync(
        { accuracy: Location.Accuracy.High, distanceInterval: 1 },
        (loc) => {
          const c = loc.coords;
          if (c.accuracy != null && c.accuracy > 50) return;
          if (c.speed != null && c.speed > 0.4) setLivePace(paceFromSpeed(c.speed));
          const last = lastRef.current;
          if (last) {
            const d = haversine(last, { latitude: c.latitude, longitude: c.longitude });
            if (d > 0.5) setDist((x) => x + d / 1000);
          }
          lastRef.current = { latitude: c.latitude, longitude: c.longitude };
          const pt: LatLng = [c.latitude, c.longitude];
          setCurrent(pt);
          const now = Date.now();
          if (now - lastEmitRef.current > 5000) {
            lastEmitRef.current = now;
            emitRunnerUpdate(c.latitude, c.longitude, profileName);
          }
          const track = trackRef.current;
          track.push(pt);
          const n = track.length;
          if (n % 5 === 0) {
            valhallaTrace(track.slice(-60)).then(setSnapped).catch(() => { });
          }
          if (n % 12 === 0) {
            valhallaRoute(track[track.length - 1], dest).then(setRoute).catch(() => { });
          }
        },
        () => setGps('denied')
      );
      subRef.current = sub;
      setGps('on');
    } catch {
      setGps('denied');
    }
  };

  const stopGps = () => {
    subRef.current?.remove();
    subRef.current = null;
    lastRef.current = null;
    trackRef.current = [];
    setGps('off');
    setLivePace(null);
    setCurrent(null);
    setSnapped([]);
    setRoute([]);
  };

  const startRun = () => {
    setRunning(true);
    setPaused(false);
    startGps();
  };

  const pauseRun = () => {
    setRunning(false);
    setPaused(true);
    subRef.current?.remove();
    subRef.current = null;
    setGps('off');
    setLivePace(null);
  };

  const stopRun = () => {
    setRunning(false);
    setRunDone(true);
    stopGps();
    emitRunnerLeave();
  };

  const reset = () => {
    setRunning(false);
    setPaused(false);
    setSecs(0);
    setDist(0);
    setRunDone(false);
    stopGps();
  };

  if (runDone) {
    return (
      <ScrollView style={{ flex: 1 }} contentContainerStyle={{ padding: 20 }}>
        <View style={{ alignItems: 'center', marginBottom: 24 }}>
          <Text style={{ fontSize: 56, marginBottom: 8 }}>🏁</Text>
          <Text style={{ fontFamily: 'sans-serif-condensed', fontSize: 36, fontWeight: '900', color: T.lime }}>RUN COMPLETE!</Text>
          <Text style={{ color: T.mut, fontSize: 14, marginTop: 4 }}>Great effort, Alex!</Text>
        </View>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 10, marginBottom: 16, backgroundColor: T.sf, borderRadius: 22, padding: 16, borderWidth: 1, borderColor: T.limeB }}>
          {([
            [dist.toFixed(2) + 'km', 'DISTANCE', T.lime],
            [fmtTime(secs), 'TIME', T.blue],
            [calcPace(secs, dist), 'PACE', T.ora],
            [Math.round(dist * 65) + ' kcal', 'CALORIES', T.red],
          ] as [string, string, string][]).map(([v, l, c]) => (
            <View key={l} style={{ width: '47%', alignItems: 'center', padding: 13, backgroundColor: T.bg, borderRadius: 12, marginBottom: 6 }}>
              <Text style={{ fontFamily: 'sans-serif-condensed', fontSize: 26, fontWeight: '900', color: c, lineHeight: 28 }}>{v}</Text>
              <Text style={{ color: T.mut, fontSize: 10, marginTop: 3 }}>{l}</Text>
            </View>
          ))}
        </View>
        <View style={{ flexDirection: 'row', gap: 10 }}>
          <Pressable
            onPress={() => onShareRun(dist, calcPace(secs, dist))}
            style={({ pressed }) => [{
              flex: 1, paddingVertical: 13, borderRadius: 13, backgroundColor: T.limeDim, borderWidth: 1, borderColor: T.limeB, alignItems: 'center',
            }, pressed && { transform: [{ scale: 0.96 }] }]}
          >
            <Text style={{ color: T.lime, fontWeight: '700', fontSize: 14 }}>↗ Share Run</Text>
          </Pressable>
          <Pressable onPress={reset} style={({ pressed }) => [{
            flex: 1, paddingVertical: 13, borderRadius: 13, backgroundColor: T.sf, borderWidth: 1, borderColor: T.brd, alignItems: 'center',
          }, pressed && { transform: [{ scale: 0.96 }] }]}>
            <Text style={{ color: T.txt, fontWeight: '600', fontSize: 14 }}>New Run</Text>
          </Pressable>
        </View>
      </ScrollView>
    );
  }

  return (
    <View style={{ flex: 1 }}>
      <View style={{ paddingHorizontal: 20, paddingVertical: 8, flexDirection: 'row', gap: 6 }}>
        {([
          { id: 'map' as const, l: '🗺 MAP' },
          { id: 'live' as const, l: '🛰 LIVE MAP' },
          { id: 'nav3d' as const, l: '🏔 3D NAV' },
        ]).map((m) => (
          <Pressable
            key={m.id}
            onPress={() => setRunMode(m.id)}
            style={({ pressed }) => [{
              flex: 1, paddingVertical: 8, borderRadius: 10, alignItems: 'center',
              backgroundColor: runMode === m.id ? T.limeDim : 'transparent',
              borderWidth: 1, borderColor: runMode === m.id ? T.limeB : T.brd,
            }, pressed && { transform: [{ scale: 0.96 }] }]}
          >
            <Text style={{ color: runMode === m.id ? T.lime : T.mut, fontWeight: '600', fontSize: 11.5 }}>
              {m.l}
            </Text>
          </Pressable>
        ))}
      </View>

      <View style={{ marginHorizontal: 20, borderRadius: 22, overflow: 'hidden', height: 218, position: 'relative' }}>
        {runMode === 'live' ? (
          <RealMap current={current} snapped={snapped} route={route} dest={dest} />
        ) : runMode === 'map' ? (
          <RunMap running={running} />
        ) : (
          <Nav3D running={running} />
        )}
        {running && (
          <View style={{ position: 'absolute', top: 10, right: 10, backgroundColor: 'rgba(7,8,15,.8)', borderRadius: 20, paddingHorizontal: 10, paddingVertical: 4, flexDirection: 'row', alignItems: 'center', gap: 6, borderWidth: 1, borderColor: `${T.red}40` }}>
            <View style={{ width: 6, height: 6, borderRadius: 3, backgroundColor: T.red }} />
            <Text style={{ color: T.txt, fontSize: 11, fontWeight: '700' }}>LIVE</Text>
          </View>
        )}
        <View style={{ position: 'absolute', bottom: 10, left: 10, backgroundColor: 'rgba(7,8,15,.8)', borderRadius: 12, paddingHorizontal: 10, paddingVertical: 5, flexDirection: 'row', alignItems: 'center', gap: 6, borderWidth: 1, borderColor: gps === 'on' ? `${T.lime}40` : T.brd }}>
          <View style={{ width: 6, height: 6, borderRadius: 3, backgroundColor: gps === 'on' ? T.lime : gps === 'searching' ? T.ora : T.mut }} />
          <Text style={{ color: gps === 'on' ? T.lime : T.mut, fontSize: 10, fontWeight: '700', letterSpacing: 0.5 }}>
            {gps === 'on' ? 'GPS LIVE' : gps === 'searching' ? 'GPS ACQUIRING…' : gps === 'denied' ? 'GPS DENIED' : 'SIM MODE'}
          </Text>
        </View>
      </View>

      <View style={{ paddingHorizontal: 20, paddingTop: 14, flex: 1 }}>
        <View style={{ alignItems: 'center', marginBottom: 14 }}>
          <Text style={{ fontFamily: 'sans-serif-condensed', fontSize: 68, fontWeight: '900', color: running ? T.lime : T.txt, lineHeight: 70, letterSpacing: -2 }}>
            {fmtTime(secs)}
          </Text>
          <Text style={{ color: T.mut, fontSize: 11, letterSpacing: 2 }}>ELAPSED TIME</Text>
        </View>
        <View style={{ flexDirection: 'row', gap: 8, marginBottom: 18 }}>
          <StatBox val={dist.toFixed(2)} unit="km" label="DISTANCE" />
          <StatBox val={livePace ?? calcPace(secs, dist)} unit="/km" label="PACE" color={T.blue} />
          <StatBox val={String(Math.round(dist * 65))} label="KCAL" color={T.ora} />
        </View>
        <View style={{ flexDirection: 'row', gap: 14, justifyContent: 'center', alignItems: 'center' }}>
          {!running && !paused ? (
            <Pressable
              onPress={startRun}
              style={({ pressed }) => [{
                width: 78, height: 78, borderRadius: 39, backgroundColor: '#9BD80A', alignItems: 'center', justifyContent: 'center',
                shadowColor: T.lime, shadowOpacity: 0.5, shadowRadius: 18, elevation: 10,
              }, pressed && { transform: [{ scale: 0.94 }] }]}
            >
              <Text style={{ fontSize: 26, color: '#000' }}>▶</Text>
            </Pressable>
          ) : running ? (
            <>
              <Pressable
                onPress={pauseRun}
                style={({ pressed }) => [{
                  width: 58, height: 58, borderRadius: 29, backgroundColor: T.sf, borderWidth: 1, borderColor: T.brd, alignItems: 'center', justifyContent: 'center',
                }, pressed && { transform: [{ scale: 0.94 }] }]}
              >
                <Text style={{ fontSize: 20, color: T.txt }}>⏸</Text>
              </Pressable>
              <View style={{ width: 76, height: 76, borderRadius: 38, backgroundColor: '#9BD80A', alignItems: 'center', justifyContent: 'center', position: 'relative' }}>
                <View style={{ position: 'absolute', width: 76, height: 76, borderRadius: 38, borderWidth: 2, borderColor: T.lime, opacity: 0.5 }} />
                <Text style={{ fontSize: 26 }}>🏃</Text>
              </View>
              <Pressable
                onPress={stopRun}
                style={({ pressed }) => [{
                  width: 58, height: 58, borderRadius: 29, backgroundColor: 'rgba(255,71,71,.1)', borderWidth: 1, borderColor: `${T.red}40`, alignItems: 'center', justifyContent: 'center',
                }, pressed && { transform: [{ scale: 0.94 }] }]}
              >
                <Text style={{ fontSize: 18, color: T.red }}>■</Text>
              </Pressable>
            </>
          ) : (
            <>
              <Pressable
                onPress={startRun}
                style={({ pressed }) => [{
                  width: 78, height: 78, borderRadius: 39, backgroundColor: '#9BD80A', alignItems: 'center', justifyContent: 'center',
                  shadowColor: T.lime, shadowOpacity: 0.5, shadowRadius: 18, elevation: 10,
                }, pressed && { transform: [{ scale: 0.94 }] }]}
              >
                <Text style={{ fontSize: 22, color: '#000' }}>▶</Text>
              </Pressable>
              <Pressable
                onPress={stopRun}
                style={({ pressed }) => [{
                  width: 58, height: 58, borderRadius: 29, backgroundColor: 'rgba(255,71,71,.1)', borderWidth: 1, borderColor: `${T.red}40`, alignItems: 'center', justifyContent: 'center',
                }, pressed && { transform: [{ scale: 0.94 }] }]}
              >
                <Text style={{ fontSize: 18, color: T.red }}>■</Text>
              </Pressable>
            </>
          )}
        </View>
      </View>
    </View>
  );
}

function Radar({ runners, center }: { runners: LiveRunner[]; center: LatLng }) {
  const sweep = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    const loop = Animated.loop(Animated.timing(sweep, { toValue: 360, duration: 9000, useNativeDriver: true, easing: Easing.linear }));
    loop.start();
    return () => loop.stop();
  }, [sweep]);

  const dots = runners
    .map((r) => {
      const d = haversine({ latitude: center[0], longitude: center[1] }, { latitude: r.lat, longitude: r.lng });
      const rad = Math.min(84, (d / 3000) * 84);
      const ang = Math.atan2(r.lat - center[0], r.lng - center[1]);
      return { x: 95 + rad * Math.cos(ang), y: 95 + rad * Math.sin(ang), active: r.active };
    })
    .slice(0, 8);

  return (
    <View style={{ width: 190, height: 190, alignSelf: 'center', marginBottom: 20, borderRadius: 95, backgroundColor: 'rgba(180,255,0,.025)', borderWidth: 1, borderColor: T.limeB, overflow: 'hidden' }}>
      <Svg width={190} height={190} viewBox="0 0 190 190" style={StyleSheet.absoluteFill}>
        {[63, 96, 130].map((r) => (
          <Circle key={r} cx={95} cy={95} r={r} fill="none" stroke={T.lime} strokeOpacity={0.2} strokeWidth={0.8} />
        ))}
        <Line x1={0} y1={95} x2={190} y2={95} stroke={T.lime} strokeOpacity={0.08} strokeWidth={0.8} />
        <Line x1={95} y1={0} x2={95} y2={190} stroke={T.lime} strokeOpacity={0.08} strokeWidth={0.8} />
        {dots.map((r, i) => (
          <Circle
            key={i}
            cx={r.x}
            cy={r.y}
            r={5}
            fill={r.active ? T.lime : T.mut}
          />
        ))}
        <Circle cx={95} cy={95} r={6} fill={T.blue} />
      </Svg>
      <Animated.View
        pointerEvents="none"
        style={[StyleSheet.absoluteFill, {
          transform: [{ rotate: sweep.interpolate({ inputRange: [0, 360], outputRange: ['0deg', '360deg'] }) }],
        }]}
      >
        <Svg width={190} height={190} viewBox="0 0 190 190" style={StyleSheet.absoluteFill}>
          <Line x1={95} y1={95} x2={190} y2={95} stroke={T.lime} strokeOpacity={0.7} strokeWidth={1.5} />
        </Svg>
      </Animated.View>
    </View>
  );
}

function HexMap({ center, runners }: { center: LatLng; runners: LiveRunner[] }) {
  const data = useMemo(() => {
    const res = 9;
    const userHex = latLngToCell(center[0], center[1], res);
    const ring = gridDisk(userHex, 2);
    const hexCenter = cellToLatLng(userHex);
    const bnd = cellToBoundary(userHex);
    const edgeDeg = haversine({ latitude: bnd[0][0], longitude: bnd[0][1] }, { latitude: bnd[1][0], longitude: bnd[1][1] }) / 111320;
    const scale = 15 / edgeDeg;
    const proj = (lat: number, lng: number) => ({
      x: (lng - hexCenter[1]) * Math.cos((hexCenter[0] * Math.PI) / 180) * scale,
      y: (hexCenter[0] - lat) * scale,
    });
    const counts: Record<string, number> = {};
    runners.forEach((r) => {
      const h = latLngToCell(r.lat, r.lng, res);
      counts[h] = (counts[h] ?? 0) + 1;
    });
    const hexes = ring.map((h) => {
      const c = cellToLatLng(h);
      const p = proj(c[0], c[1]);
      const poly = cellToBoundary(h)
        .map(([la, ln]) => {
          const q = proj(la, ln);
          return `${q.x.toFixed(1)},${q.y.toFixed(1)}`;
        })
        .join(' ');
      return { h, x: p.x, y: p.y, poly, count: counts[h] ?? 0, isUser: h === userHex };
    });
    const xs = hexes.map((hx) => hx.x);
    const ys = hexes.map((hx) => hx.y);
    const minX = Math.min(...xs) - 22;
    const minY = Math.min(...ys) - 22;
    const W = Math.max(...xs) - minX + 22;
    const H = Math.max(...ys) - minY + 22;
    const dots = runners.map((r) => {
      const h = latLngToCell(r.lat, r.lng, res);
      const c = cellToLatLng(h);
      return { ...proj(c[0], c[1]), active: r.active, name: r.name };
    });
    return { hexes, dots, minX, minY, W, H };
  }, [center, runners]);

  return (
    <View style={{ backgroundColor: T.sf, borderRadius: 16, padding: 14, marginBottom: 12, borderWidth: 1, borderColor: T.brd }}>
      <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 10 }}>
        <Text style={{ fontFamily: 'sans-serif-condensed', fontSize: 16, fontWeight: '800', color: T.txt }}>HEX NEIGHBORHOOD</Text>
        <Text style={{ color: T.mut, fontSize: 11 }}>H3 res 9 · 0.17km hexes</Text>
      </View>
      <Svg width="100%" height={data.H} viewBox={`${data.minX} ${data.minY} ${data.W} ${data.H}`}>
        {data.hexes.map((hx) => (
          <Polygon
            key={hx.h}
            points={hx.poly}
            fill={hx.isUser ? `${T.blue}30` : hx.count > 0 ? `${T.lime}${15 + hx.count * 10}` : 'rgba(255,255,255,.03)'}
            stroke={hx.isUser ? T.blue : hx.count > 0 ? T.lime : T.brd}
            strokeWidth={1}
          />
        ))}
        {data.dots.map((d, i) => (
          <Circle key={i} cx={d.x} cy={d.y} r={2.5} fill={d.active ? T.lime : T.mut} />
        ))}
      </Svg>
      <View style={{ flexDirection: 'row', gap: 14, marginTop: 10, flexWrap: 'wrap' }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 5 }}>
          <View style={{ width: 10, height: 10, borderRadius: 2, backgroundColor: `${T.blue}30`, borderWidth: 1, borderColor: T.blue }} />
          <Text style={{ color: T.mut, fontSize: 11 }}>You</Text>
        </View>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 5 }}>
          <View style={{ width: 10, height: 10, borderRadius: 2, backgroundColor: `${T.lime}30`, borderWidth: 1, borderColor: T.lime }} />
          <Text style={{ color: T.mut, fontSize: 11 }}>Runners in hex</Text>
        </View>
        <Text style={{ color: T.mut, fontSize: 11 }}>
          {data.dots.filter((d) => d.active).length} active nearby
        </Text>
      </View>
    </View>
  );
}

function DiscoverScreen({ routes, runners, liveRunners, onStartRun }: { routes: RouteInfo[]; runners: NearbyRunner[]; liveRunners: LiveRunner[]; onStartRun: (target?: LatLng) => void }) {
  const [discTab, setDiscTab] = useState<'nearby' | 'routes' | 'ai'>('nearby');
  const [aiRoute, setAiRoute] = useState<AiRoute | null>(null);
  const [aiLoading, setAiLoading] = useState(false);
  const [userLoc, setUserLoc] = useState<LatLng | null>(null);

  useEffect(() => {
    let alive = true;
    (async () => {
      try {
        const { status } = await Location.requestForegroundPermissionsAsync();
        if (status !== 'granted') return;
        const pos = await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Balanced });
        if (alive && pos.coords.latitude != null && pos.coords.longitude != null) {
          setUserLoc([pos.coords.latitude, pos.coords.longitude]);
        }
      } catch { }
    })();
    return () => {
      alive = false;
    };
  }, []);

  const liveNames = new Set(liveRunners.map((r) => r.name));
  const nearbyRunners = runners.map((r) => ({ ...r, active: r.active || liveNames.has(r.name) }));

  const generate = async () => {
    if (aiLoading) return;
    setAiLoading(true);
    setAiRoute(null);
    const apiKey = process.env.EXPO_PUBLIC_ANTHROPIC_API_KEY;
    try {
      if (!apiKey) throw new Error('NO_KEY');
      const res = await fetch('https://api.anthropic.com/v1/messages', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-api-key': apiKey,
          'anthropic-version': '2023-06-01',
        },
        body: JSON.stringify({
          model: 'claude-sonnet-4-20250514',
          max_tokens: 1000,
          messages: [{
            role: 'user',
            content: 'You are an AI running coach for iRUN. Generate a personalized running route for: Level=Intermediate, TotalKm=234, Streak=7 days, Location=Dar es Salaam Tanzania. Respond ONLY in valid JSON no markdown: {"routeName":"","distance":0,"difficulty":"","estimatedTime":"","terrain":"","safetyScore":0,"description":"","tips":["","",""],"elevationGain":0,"highlights":["",""]}',
          }],
        }),
      });
      if (!res.ok) throw new Error(`API ${res.status}`);
      const data = await res.json();
      const txt = data.content?.find((b: { type: string }) => b.type === 'text')?.text || '{}';
      setAiRoute(JSON.parse(txt.replace(/```json|```/g, '').trim()));
    } catch (e) {
      setAiRoute({ error: e instanceof Error && e.message === 'NO_KEY'
        ? 'Set EXPO_PUBLIC_ANTHROPIC_API_KEY in mobile/.env to enable AI routes.'
        : 'Could not generate route. Check connection & API key.' });
    }
    setAiLoading(false);
  };

  return (
    <View style={{ flex: 1 }}>
      <View style={{ paddingHorizontal: 20, paddingVertical: 6 }}>
        <Text style={{ fontFamily: 'sans-serif-condensed', fontSize: 28, fontWeight: '900', color: T.txt }}>DISCOVER</Text>
      </View>
      <View style={{ paddingHorizontal: 20, paddingBottom: 12, flexDirection: 'row', gap: 6 }}>
        {([
          { id: 'nearby' as const, l: '📍 Nearby' },
          { id: 'routes' as const, l: '🗺 Routes' },
          { id: 'ai' as const, l: '🤖 AI Route' },
        ]).map((tab) => (
          <Pressable
            key={tab.id}
            onPress={() => setDiscTab(tab.id)}
            style={({ pressed }) => [{
              flex: 1, paddingVertical: 7, borderRadius: 10, alignItems: 'center',
              backgroundColor: discTab === tab.id ? T.limeDim : 'transparent',
              borderWidth: 1, borderColor: discTab === tab.id ? T.limeB : T.brd,
            }, pressed && { transform: [{ scale: 0.96 }] }]}
          >
            <Text style={{ color: discTab === tab.id ? T.lime : T.mut, fontSize: 12, fontWeight: '600' }}>{tab.l}</Text>
          </Pressable>
        ))}
      </View>

      <ScrollView style={{ flex: 1 }} contentContainerStyle={{ paddingHorizontal: 20, paddingBottom: 24 }}>
        {discTab === 'nearby' && (
          <>
            <Radar runners={liveRunners} center={userLoc ?? USER_LOC} />
            <HexMap center={userLoc ?? USER_LOC} runners={liveRunners} />
            {nearbyRunners.map((r, i) => (
              <View key={r.name} style={{ backgroundColor: T.sf, borderRadius: 16, padding: 13, marginBottom: 10, borderWidth: 1, borderColor: T.brd, flexDirection: 'row', alignItems: 'center', gap: 12 }}>
                <View style={{ position: 'relative' }}>
                  <Ava emoji="👤" size={42} bg={`hsl(${i * 70 + 30},35%,17%)`} />
                  {r.active && <View style={{ position: 'absolute', bottom: 1, right: 1, width: 10, height: 10, borderRadius: 5, backgroundColor: T.lime, borderWidth: 2, borderColor: T.bg }} />}
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={{ color: T.txt, fontWeight: '600', fontSize: 14 }}>{r.name}</Text>
                  <Text style={{ color: T.mut, fontSize: 12 }}>📍 {r.dist} · ⚡ {r.pace}/km</Text>
                </View>
                <View style={{ alignItems: 'flex-end', gap: 4 }}>
                  <Pill text={r.level} color={r.lc} />
                  <Pressable style={({ pressed }) => [{
                    backgroundColor: T.limeDim, borderWidth: 1, borderColor: T.limeB, borderRadius: 8, paddingHorizontal: 8, paddingVertical: 3,
                  }, pressed && { transform: [{ scale: 0.94 }] }]}>
                    <Text style={{ color: T.lime, fontSize: 11, fontWeight: '600' }}>Follow</Text>
                  </Pressable>
                </View>
              </View>
            ))}
          </>
        )}

        {discTab === 'routes' && routes.map((rt, i) => (
          <View key={rt.name} style={{ backgroundColor: T.sf, borderRadius: 20, padding: 16, marginBottom: 12, borderWidth: 1, borderColor: T.brd }}>
            <View style={{ height: 58, marginBottom: 10, position: 'relative' }}>
              <Svg width="100%" height={58} viewBox="0 0 300 60">
                <Defs>
                  <LinearGradient id={`eg${i}`} x1="0" y1="0" x2="0" y2="1">
                    <Stop offset="0" stopColor={rt.color} stopOpacity={0.28} />
                    <Stop offset="1" stopColor={rt.color} stopOpacity={0.02} />
                  </LinearGradient>
                </Defs>
                <Path d={`${rt.path} L300,60 L0,60 Z`} fill={`url(#eg${i})`} />
                <Path d={rt.path} fill="none" stroke={rt.color} strokeWidth={2} />
              </Svg>
              <View style={{ position: 'absolute', top: 4, right: 4 }}>
                <Pill text={rt.diff} color={rt.diff === 'Easy' ? T.lime : rt.diff === 'Medium' ? T.blue : T.red} />
              </View>
            </View>
            <Text style={{ fontFamily: 'sans-serif-condensed', fontSize: 22, fontWeight: '800', color: T.txt, marginBottom: 5 }}>{rt.name}</Text>
            <View style={{ flexDirection: 'row', gap: 12, marginBottom: 12, flexWrap: 'wrap' }}>
              <Text style={{ color: rt.color, fontWeight: '700', fontSize: 13 }}>{rt.dist} km</Text>
              <Text style={{ color: T.mut, fontSize: 13 }}>↑ {rt.elev}m</Text>
              <Text style={{ color: T.mut, fontSize: 13 }}>⭐ {rt.rating}</Text>
              <Text style={{ color: T.mut, fontSize: 13 }}>👟 {rt.runners}</Text>
            </View>
            <Pressable
              onPress={() => onStartRun(rt.target)}
              style={({ pressed }) => [{
                paddingVertical: 10, borderRadius: 12, alignItems: 'center',
                borderWidth: 1, borderColor: `${rt.color}45`, backgroundColor: `${rt.color}0F`,
              }, pressed && { transform: [{ scale: 0.97 }] }]}
            >
              <Text style={{ color: rt.color, fontWeight: '700', fontSize: 14 }}>Start This Route →</Text>
            </Pressable>
          </View>
        ))}

        {discTab === 'ai' && (
          <>
            <View style={{ backgroundColor: 'rgba(180,255,0,.05)', borderWidth: 1, borderColor: T.limeB, borderRadius: 20, padding: 18, marginBottom: 16 }}>
              <Text style={{ fontSize: 30, marginBottom: 8 }}>🤖</Text>
              <Text style={{ fontFamily: 'sans-serif-condensed', fontSize: 22, fontWeight: '900', color: T.txt, marginBottom: 6 }}>AI ROUTE ADVISOR</Text>
              <Text style={{ color: T.mut, fontSize: 13, lineHeight: 19, marginBottom: 14 }}>
                Get a personalized route recommendation powered by AI, based on your fitness level, running history & local conditions.
              </Text>
              <Pressable
                onPress={generate}
                style={({ pressed }) => [{
                  paddingVertical: 12, borderRadius: 12, alignItems: 'center',
                  backgroundColor: aiLoading ? T.sf : '#9BD80A',
                  borderWidth: aiLoading ? 1 : 0, borderColor: aiLoading ? T.brd : 'transparent',
                  opacity: aiLoading ? 0.7 : 1,
                }, pressed && { transform: [{ scale: 0.97 }] }]}
              >
                <Text style={{ fontWeight: '900', fontSize: 15, color: aiLoading ? T.mut : '#000', fontFamily: 'sans-serif-condensed', letterSpacing: 0.5 }}>
                  {aiLoading ? '⏳  GENERATING...' : '✨  GET MY ROUTE'}
                </Text>
              </Pressable>
            </View>

            {aiRoute && !aiRoute.error && (
              <View style={{ backgroundColor: T.sf, borderRadius: 20, padding: 18, borderWidth: 1, borderColor: T.limeB, marginBottom: 16 }}>
                <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: 12 }}>
                  <View>
                    <Text style={{ fontFamily: 'sans-serif-condensed', fontSize: 22, fontWeight: '900', color: T.lime }}>{aiRoute.routeName || 'AI Route'}</Text>
                    <Text style={{ color: T.mut, fontSize: 12, marginTop: 3 }}>{aiRoute.terrain || 'Mixed'}</Text>
                  </View>
                  <View style={{ alignItems: 'flex-end', gap: 5 }}>
                    <Pill text={aiRoute.difficulty || 'Medium'} color={aiRoute.difficulty === 'Easy' ? T.lime : aiRoute.difficulty === 'Hard' ? T.red : T.blue} />
                    <Pill text={`★ ${aiRoute.safetyScore ?? '—'}/5`} color={T.ora} />
                  </View>
                </View>
                <View style={{ flexDirection: 'row', gap: 8, marginBottom: 14 }}>
                  {([
                    [String(aiRoute.distance ?? '—') + 'km', 'DIST', T.lime],
                    [aiRoute.estimatedTime || '—', 'TIME', T.blue],
                    ['↑' + String(aiRoute.elevationGain ?? 0) + 'm', 'ELEV', T.ora],
                  ] as [string, string, string][]).map(([v, l, c]) => (
                    <View key={l} style={{ flex: 1, backgroundColor: T.bg, borderRadius: 10, paddingVertical: 9, alignItems: 'center' }}>
                      <Text style={{ fontFamily: 'sans-serif-condensed', fontSize: 20, fontWeight: '900', color: c }}>{v}</Text>
                      <Text style={{ color: T.mut, fontSize: 10, marginTop: 2 }}>{l}</Text>
                    </View>
                  ))}
                </View>
                <Text style={{ color: T.soft, fontSize: 13, lineHeight: 21, marginBottom: 12 }}>{aiRoute.description || ''}</Text>
                {aiRoute.highlights && aiRoute.highlights.length > 0 && (
                  <>
                    <Text style={{ color: T.lime, fontWeight: '700', fontSize: 12, marginBottom: 7 }}>✨ HIGHLIGHTS</Text>
                    {aiRoute.highlights.map((hlt, i) => (
                      <View key={i} style={{ flexDirection: 'row', gap: 7, marginBottom: 4 }}>
                        <Text style={{ color: T.lime }}>→</Text>
                        <Text style={{ color: T.soft, fontSize: 13, flex: 1 }}>{hlt}</Text>
                      </View>
                    ))}
                  </>
                )}
                {aiRoute.tips && aiRoute.tips.length > 0 && (
                  <>
                    <Text style={{ color: T.blue, fontWeight: '700', fontSize: 12, marginTop: 10, marginBottom: 7 }}>💡 TIPS</Text>
                    {aiRoute.tips.map((tp, i) => (
                      <View key={i} style={{ flexDirection: 'row', gap: 7, marginBottom: 4 }}>
                        <Text style={{ color: T.blue }}>·</Text>
                        <Text style={{ color: T.soft, fontSize: 13, flex: 1 }}>{tp}</Text>
                      </View>
                    ))}
                  </>
                )}
                <Pressable
                  onPress={() => onStartRun()}
                  style={({ pressed }) => [{
                    marginTop: 14, paddingVertical: 12, borderRadius: 12, alignItems: 'center', backgroundColor: '#9BD80A',
                  }, pressed && { transform: [{ scale: 0.97 }] }]}
                >
                  <Text style={{ color: '#000', fontWeight: '900', fontSize: 14, fontFamily: 'sans-serif-condensed' }}>🏃  START THIS ROUTE</Text>
                </Pressable>
              </View>
            )}
            {aiRoute?.error && (
              <View style={{ backgroundColor: 'rgba(255,71,71,.09)', borderWidth: 1, borderColor: `${T.red}35`, borderRadius: 14, padding: 14, alignItems: 'center' }}>
                <Text style={{ color: T.red, fontSize: 13, textAlign: 'center' }}>{aiRoute.error}</Text>
              </View>
            )}
          </>
        )}
      </ScrollView>
    </View>
  );
}

function GroupsScreen({ groups, onToggleGroup }: { groups: Group[]; onToggleGroup: (id: number) => void }) {
  return (
    <ScrollView style={{ flex: 1 }} contentContainerStyle={{ paddingTop: 8, paddingBottom: 24 }}>
      <View style={{ paddingHorizontal: 20, paddingBottom: 14 }}>
        <Text style={{ fontFamily: 'sans-serif-condensed', fontSize: 28, fontWeight: '900', color: T.txt }}>GROUP RUNS</Text>
        <Text style={{ color: T.mut, fontSize: 13, marginTop: 2 }}>Find your running community</Text>
      </View>
      <View style={{ paddingHorizontal: 20, paddingBottom: 16 }}>
        <Pressable style={({ pressed }) => [{
          paddingVertical: 11, borderRadius: 13, backgroundColor: T.limeDim, borderWidth: 1, borderColor: T.limeB, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8,
        }, pressed && { transform: [{ scale: 0.97 }] }]}>
          <Text style={{ color: T.lime, fontWeight: '700', fontSize: 14 }}>+ Create New Group Run</Text>
        </Pressable>
      </View>
      {groups.map((g) => (
        <View key={g.id} style={{ marginHorizontal: 20, backgroundColor: T.sf, borderRadius: 20, padding: 16, marginBottom: 12, borderWidth: 1, borderColor: g.joined ? T.limeB : T.brd }}>
          <View style={{ flexDirection: 'row', justifyContent: 'space-between', marginBottom: 10 }}>
            <View>
              <Text style={{ fontFamily: 'sans-serif-condensed', fontSize: 19, fontWeight: '800', color: T.txt }}>{g.name}</Text>
              <Text style={{ color: T.mut, fontSize: 12, marginTop: 2 }}>by {g.org}</Text>
            </View>
            {g.joined ? <Pill text="JOINED" color={T.lime} /> : <View />}
          </View>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 12, marginBottom: 12 }}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
              <Text style={{ fontSize: 13 }}>📅</Text>
              <Text style={{ color: T.soft, fontSize: 13 }}>{g.time}</Text>
            </View>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
              <Text style={{ fontSize: 13 }}>🗺</Text>
              <Text style={{ color: T.soft, fontSize: 13 }}>{g.route}</Text>
            </View>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
              <Text style={{ fontSize: 13 }}>📏</Text>
              <Text style={{ color: T.soft, fontSize: 13 }}>{g.dist} km</Text>
            </View>
          </View>
          <View style={{ marginBottom: 12 }}>
            <View style={{ flexDirection: 'row', justifyContent: 'space-between', marginBottom: 5 }}>
              <Text style={{ color: T.mut, fontSize: 12 }}>Participants</Text>
              <Text style={{ color: T.txt, fontSize: 12, fontWeight: '600' }}>{g.p} / {g.max}</Text>
            </View>
            <View style={{ height: 4, backgroundColor: T.bg, borderRadius: 2, overflow: 'hidden' }}>
              <View style={{ height: '100%', width: `${(g.p / g.max) * 100}%`, backgroundColor: '#9BD80A', borderRadius: 2 }} />
            </View>
          </View>
          <Pressable
            onPress={() => onToggleGroup(g.id)}
            style={({ pressed }) => [{
              paddingVertical: 10, borderRadius: 12, alignItems: 'center',
              backgroundColor: g.joined ? 'rgba(255,71,71,.09)' : T.limeDim,
              borderWidth: 1, borderColor: g.joined ? `${T.red}35` : T.limeB,
            }, pressed && { transform: [{ scale: 0.97 }] }]}
          >
            <Text style={{ color: g.joined ? T.red : T.lime, fontWeight: '700', fontSize: 14 }}>{g.joined ? 'Leave Run' : 'Join Run'}</Text>
          </Pressable>
        </View>
      ))}
    </ScrollView>
  );
}

function ProfileScreen({ profile, week, totalWeek }: { profile: Profile; week: number[]; totalWeek: number }) {
  const wd = week.length === 7 ? week : [3.2, 5.5, 0, 8.1, 4.2, 10.3, 6.7];
  const mx = Math.max(...wd);
  const days = ['M', 'T', 'W', 'T', 'F', 'S', 'S'];
  const achs = [
    { n: 'First Run', ic: '🏁', e: true },
    { n: 'First 5K', ic: '⭐', e: true },
    { n: '10K Club', ic: '🔟', e: true },
    { n: '7-Day', ic: '🔥', e: true },
    { n: 'Early Bird', ic: '🌅', e: true },
    { n: 'Night Owl', ic: '🌙', e: true },
    { n: 'Marathon', ic: '🏅', e: false },
    { n: '100K', ic: '💯', e: false },
    { n: 'Speed', ic: '⚡', e: false },
    { n: 'Social', ic: '👥', e: false },
  ];

  return (
    <ScrollView style={{ flex: 1 }} contentContainerStyle={{ paddingTop: 8, paddingBottom: 24 }}>
      <View style={{ paddingHorizontal: 20, paddingBottom: 18 }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 14, marginBottom: 16 }}>
          <View style={{ position: 'relative' }}>
            <View style={{ width: 70, height: 70, borderRadius: 35, backgroundColor: '#202D48', alignItems: 'center', justifyContent: 'center', borderWidth: 2, borderColor: T.lime }}>
              <Text style={{ fontSize: 30 }}>🏃‍♂️</Text>
            </View>
            <View style={{ position: 'absolute', bottom: 2, right: 2, width: 18, height: 18, borderRadius: 9, backgroundColor: T.lime, borderWidth: 2, borderColor: T.bg, alignItems: 'center', justifyContent: 'center' }}>
              <Text style={{ fontSize: 10, color: '#000', fontWeight: '800' }}>✓</Text>
            </View>
          </View>
          <View>
            <Text style={{ fontFamily: 'sans-serif-condensed', fontSize: 26, fontWeight: '900', color: T.txt }}>{profile.name}</Text>
            <Text style={{ color: T.mut, fontSize: 13, marginBottom: 5 }}>{profile.handle}</Text>
            <View style={{ alignSelf: 'flex-start' }}><Pill text={profile.level} color={profile.level_color} /></View>
          </View>
        </View>
      </View>

      <View style={{ marginHorizontal: 20, marginBottom: 18, backgroundColor: T.sf, borderRadius: 16, borderWidth: 1, borderColor: T.brd, flexDirection: 'row' }}>
        {([
          [String(Math.round(profile.total_km)), 'KM'],
          [String(profile.runs), 'RUNS'],
          [String(profile.followers), 'FOLLOWERS'],
          [String(profile.following), 'FOLLOWING'],
        ] as [string, string][]).map(([v, l], i) => (
          <View key={l} style={{ flex: 1, alignItems: 'center', paddingVertical: 11, borderRightWidth: i < 3 ? 1 : 0, borderRightColor: T.brd }}>
            <Text style={{ fontFamily: 'sans-serif-condensed', fontSize: 21, fontWeight: '900', color: T.lime, lineHeight: 22 }}>{v}</Text>
            <Text style={{ color: T.mut, fontSize: 10, marginTop: 2 }}>{l}</Text>
          </View>
        ))}
      </View>

      <View style={{ paddingHorizontal: 20, marginBottom: 18 }}>
        <Text style={{ fontFamily: 'sans-serif-condensed', fontSize: 20, fontWeight: '900', color: T.txt, marginBottom: 12 }}>THIS WEEK</Text>
        <View style={{ backgroundColor: T.sf, borderRadius: 20, padding: 16, borderWidth: 1, borderColor: T.brd }}>
          <View style={{ flexDirection: 'row', alignItems: 'flex-end', gap: 5, height: 80, marginBottom: 6 }}>
            {wd.map((v, i) => (
              <View key={i} style={{ flex: 1, alignItems: 'center', justifyContent: 'flex-end', height: '100%' }}>
                <View style={{
                  width: '100%', borderRadius: 4,
                  height: v > 0 ? `${(v / mx) * 100}%` : 4,
                  backgroundColor: v > 0 ? (i === 6 ? T.lime : `${T.lime}88`) : T.brd,
                  minHeight: 4,
                }} />
              </View>
            ))}
          </View>
          <View style={{ flexDirection: 'row', gap: 5 }}>
            {days.map((d, i) => (
              <View key={i} style={{ flex: 1, alignItems: 'center' }}>
                <Text style={{ color: i === 6 ? T.lime : T.mut, fontSize: 11, fontWeight: i === 6 ? '700' : '400' }}>{d}</Text>
              </View>
            ))}
          </View>
          <Text style={{ marginTop: 10, color: T.soft, fontSize: 13 }}>
            Total this week: <Text style={{ color: T.lime, fontWeight: '700' }}>{totalWeek.toFixed(1)} km</Text>
          </Text>
        </View>
      </View>

      <View style={{ paddingHorizontal: 20 }}>
        <Text style={{ fontFamily: 'sans-serif-condensed', fontSize: 20, fontWeight: '900', color: T.txt, marginBottom: 12 }}>ACHIEVEMENTS</Text>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
          {achs.map((a) => (
            <View key={a.n} style={{
              width: '18.4%', aspectRatio: 1, borderRadius: 14, alignItems: 'center', justifyContent: 'center', gap: 3, padding: 5,
              backgroundColor: a.e ? T.limeDim : T.sf,
              borderWidth: 1, borderColor: a.e ? T.limeB : T.brd,
              opacity: a.e ? 1 : 0.4,
            }}>
              <Text style={{ fontSize: 18 }}>{a.ic}</Text>
              <Text style={{ fontSize: 8, color: a.e ? T.lime : T.mut, textAlign: 'center', lineHeight: 9 }}>{a.n}</Text>
            </View>
          ))}
        </View>
      </View>
    </ScrollView>
  );
}

export default function App() {
  const [conn, setConn] = useState<ConnState>('connecting');
  const [connError, setConnError] = useState('');
  const [screen, setScreen] = useState<Screen>('home');
  const [feed, setFeed] = useState<FeedPost[]>([]);
  const [groups, setGroups] = useState<Group[]>([]);
  const [routes, setRoutes] = useState<RouteInfo[]>([]);
  const [runners, setRunners] = useState<NearbyRunner[]>([]);
  const [liveRunners, setLiveRunners] = useState<LiveRunner[]>([]);
  const [profile, setProfile] = useState<Profile | null>(null);
  const [week, setWeek] = useState<number[]>([]);
  const [totalWeek, setTotalWeek] = useState(0);
  const [runTarget, setRunTarget] = useState<LatLng | null>(null);

  const connect = async () => {
    setConn('connecting');
    setConnError('');
    try {
      const ok = await apiHealth();
      if (!ok) throw new Error('Server unreachable');
      const me = await registerMe();
      const [f, g, r, rn, p] = await Promise.all([
        apiGet<FeedPost[]>(`/feed?userId=${me.id}`),
        apiGet<Group[]>(`/groups?userId=${me.id}`),
        apiGet<RouteInfo[]>(`/routes`),
        apiGet<NearbyRunner[]>(`/runners`),
        apiGet<ProfileData>(`/profile/${me.id}`),
      ]);
      setProfile(me);
      setFeed(f);
      setGroups(g);
      setRoutes(r);
      setRunners(rn);
      setWeek(p.week);
      setTotalWeek(p.totalWeek);
      connectSocket({
        'live:runners': (list) => setLiveRunners(list),
        'feed:new': (post) => setFeed((cur) => (cur.some((x) => x.id === post.id) ? cur : [post, ...cur])),
        'feed:like': (u) => setFeed((cur) => cur.map((x) => (x.id === u.id ? { ...x, likes: u.likes, liked: u.liked } : x))),
        'group:update': (u) => setGroups((cur) => cur.map((g) => (g.id === u.id ? { ...g, p: u.p } : g))),
      });
      setConn('online');
    } catch (e) {
      setConnError(e instanceof Error ? e.message : String(e));
      setConn('offline');
    }
  };

  useEffect(() => {
    connect();
    return () => disconnectSocket();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const toggleLike = (id: number) => {
    setFeed((f) => f.map((p) => (p.id === id ? { ...p, liked: !p.liked, likes: p.likes + (p.liked ? -1 : 1) } : p)));
    if (profile) {
      apiPost(`/feed/${id}/like`, { userId: profile.id }).catch(() => {
        setFeed((f) => f.map((p) => (p.id === id ? { ...p, liked: !p.liked, likes: p.likes + (p.liked ? -1 : 1) } : p)));
      });
    }
  };

  const toggleGroup = (id: number) => {
    const g = groups.find((x) => x.id === id);
    if (!g || !profile) return;
    setGroups((gs) => gs.map((x) => (x.id === id ? { ...x, joined: !x.joined, p: x.p + (x.joined ? -1 : 1) } : x)));
    const path = g.joined ? `/groups/${id}/leave` : `/groups/${id}/join`;
    apiPost(path, { userId: profile.id }).catch(() => {
      setGroups((gs) => gs.map((x) => (x.id === id ? { ...x, joined: !x.joined, p: x.p + (x.joined ? -1 : 1) } : x)));
    });
  };

  const startRun = (target?: LatLng) => {
    setRunTarget(target ?? null);
    setScreen('run');
  };

  const shareRun = (km: number, pace: string) => {
    if (!profile) return;
    const kcal = Math.round(km * 65);
    apiPost('/runs', { userId: profile.id, km, pace, secs: Math.round((km / 0.0031)), kcal }).catch(() => { });
    apiPost<FeedPost>('/feed', {
      userId: profile.id,
      txt: `Finished a ${km.toFixed(2)} km run at ${pace}/km — feeling great! 🔥`,
      km: Math.round(km * 10) / 10,
      pace,
      elev: Math.round(km * 8),
    })
      .then((post) => setFeed((f) => [post, ...f]))
      .catch(() => { });
    apiGet<ProfileData>(`/profile/${profile.id}`).then((p) => {
      setProfile(p.user);
    }).catch(() => { });
    setScreen('home');
  };

  if (conn === 'connecting') {
    return (
      <SafeAreaProvider>
        <SafeAreaView style={{ flex: 1, backgroundColor: T.bg, alignItems: 'center', justifyContent: 'center', gap: 14 }}>
          <StatusBar style="light" />
          <Text style={{ fontFamily: 'sans-serif-condensed', fontSize: 34, fontWeight: '900', color: T.lime, letterSpacing: 2 }}>
            i<Text style={{ color: T.txt }}>RUN</Text>
          </Text>
          <ActivityIndicator color={T.lime} size="large" />
          <Text style={{ color: T.mut, fontSize: 13 }}>Connecting to server…</Text>
        </SafeAreaView>
      </SafeAreaProvider>
    );
  }

  if (conn === 'offline') {
    return (
      <SafeAreaProvider>
        <SafeAreaView style={{ flex: 1, backgroundColor: T.bg, alignItems: 'center', justifyContent: 'center', padding: 24 }}>
          <StatusBar style="light" />
          <Text style={{ fontSize: 44, marginBottom: 10 }}>📡</Text>
          <Text style={{ fontFamily: 'sans-serif-condensed', fontSize: 26, fontWeight: '900', color: T.txt, marginBottom: 8 }}>CAN'T REACH iRUN SERVER</Text>
          <Text style={{ color: T.soft, fontSize: 13, textAlign: 'center', lineHeight: 20, marginBottom: 6 }}>
            Start the API with:  node backend/api/server.js
          </Text>
          <Text style={{ color: T.mut, fontSize: 12, textAlign: 'center', marginBottom: 20 }}>{API_URL} · {connError}</Text>
          <Pressable
            onPress={connect}
            style={({ pressed }) => [{
              paddingVertical: 12, paddingHorizontal: 36, borderRadius: 14, backgroundColor: T.lime, alignItems: 'center',
            }, pressed && { transform: [{ scale: 0.96 }] }]}
          >
            <Text style={{ color: '#000', fontWeight: '800', fontSize: 14 }}>↻ RETRY</Text>
          </Pressable>
        </SafeAreaView>
      </SafeAreaProvider>
    );
  }

  return (
    <SafeAreaProvider>
      <SafeAreaView style={{ flex: 1, backgroundColor: T.bg }} edges={['top', 'bottom']}>
        <StatusBar style="light" />
        <AppHeader />
        <View style={{ flex: 1 }}>
          {profile && (
            <>
              {screen === 'home' && <HomeScreen feed={feed} profile={profile} onToggleLike={toggleLike} onStartRun={() => startRun()} />}
              {screen === 'discover' && <DiscoverScreen routes={routes} runners={runners} liveRunners={liveRunners} onStartRun={startRun} />}
              {screen === 'run' && <RunScreen target={runTarget} profileName={profile.name} onShareRun={shareRun} />}
              {screen === 'groups' && <GroupsScreen groups={groups} onToggleGroup={toggleGroup} />}
              {screen === 'profile' && <ProfileScreen profile={profile} week={week} totalWeek={totalWeek} />}
            </>
          )}
        </View>
        <BottomNav screen={screen} onNav={setScreen} />
      </SafeAreaView>
    </SafeAreaProvider>
  );
}