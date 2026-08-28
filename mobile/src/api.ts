import Constants from 'expo-constants';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { io, Socket } from 'socket.io-client';
import { LatLng } from './valhalla';

const hostUri = Constants.expoConfig?.hostUri;
const devHost = hostUri?.split(':')[0];
export const API_URL =
  process.env.EXPO_PUBLIC_API_URL ||
  (devHost ? `http://${devHost}:3001` : 'http://localhost:3001');

export interface FeedPost {
  id: number;
  user: string;
  handle: string;
  time: string;
  txt: string;
  km: number;
  pace: string;
  elev: number;
  likes: number;
  liked: boolean;
  comments: number;
  user_id?: number;
}

export interface Group {
  id: number;
  name: string;
  route: string;
  time: string;
  dist: number;
  p: number;
  max: number;
  joined: boolean;
  org: string;
}

export interface RouteInfo {
  id: number;
  name: string;
  dist: number;
  elev: number;
  rating: number;
  runners: number;
  diff: string;
  color: string;
  path: string;
  target: LatLng;
}

export interface NearbyRunner {
  id: number;
  name: string;
  dist: string;
  pace: string;
  level: string;
  active: boolean;
  lc: string;
}

export interface LiveRunner {
  id: string;
  name: string;
  lat: number;
  lng: number;
  active: boolean;
  bot?: boolean;
}

export interface Profile {
  id: number;
  name: string;
  handle: string;
  emoji: string;
  level: string;
  level_color: string;
  streak: number;
  total_km: number;
  runs: number;
  followers: number;
  following: number;
}

export interface ProfileData {
  user: Profile;
  week: number[];
  totalWeek: number;
}

export interface FeedLikeUpdate {
  id: number;
  likes: number;
  liked: boolean;
}

export interface GroupUpdate {
  id: number;
  p: number;
  joined: boolean;
}

const DEVICE_KEY = 'irun.deviceId';

let cachedDeviceId: string | null = null;
export async function getDeviceId(): Promise<string> {
  if (cachedDeviceId) return cachedDeviceId;
  let id = await AsyncStorage.getItem(DEVICE_KEY);
  if (!id) {
    id = `dev-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
    await AsyncStorage.setItem(DEVICE_KEY, id);
  }
  cachedDeviceId = id;
  return id;
}

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 8000);
  try {
    const res = await fetch(`${API_URL}${path}`, {
      ...init,
      headers: { 'Content-Type': 'application/json', ...(init?.headers ?? {}) },
      signal: controller.signal,
    });
    if (!res.ok) throw new Error(`${init?.method ?? 'GET'} ${path} → ${res.status}`);
    return (await res.json()) as T;
  } finally {
    clearTimeout(timer);
  }
}

export function apiGet<T>(path: string): Promise<T> {
  return request<T>(path);
}

export function apiPost<T>(path: string, body: unknown): Promise<T> {
  return request<T>(path, { method: 'POST', body: JSON.stringify(body) });
}

export function apiHealth(timeoutMs = 4000): Promise<boolean> {
  return new Promise((resolve) => {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    fetch(`${API_URL}/health`, { signal: controller.signal })
      .then((r) => resolve(r.ok))
      .catch(() => resolve(false))
      .finally(() => clearTimeout(timer));
  });
}

export async function registerMe(): Promise<Profile> {
  const deviceId = await getDeviceId();
  const data = await apiPost<{ user: Profile }>('/me', { deviceId });
  return data.user;
}

// ---------------------------------------------------------------------------
// Socket.IO
// ---------------------------------------------------------------------------
type SocketEvents = {
  'live:runners': (runners: LiveRunner[]) => void;
  'feed:new': (post: FeedPost) => void;
  'feed:like': (update: FeedLikeUpdate) => void;
  'group:update': (update: GroupUpdate) => void;
};

let socket: Socket | null = null;
let myDeviceId: string | null = null;

export function connectSocket(on: SocketEvents) {
  if (socket) socket.disconnect();
  socket = io(API_URL, { transports: ['websocket'], reconnectionAttempts: 5 });
  (Object.keys(on) as (keyof SocketEvents)[]).forEach((evt) => {
    socket!.on(evt, on[evt] as never);
  });
  return socket;
}

export async function emitRunnerUpdate(lat: number, lng: number, name: string) {
  if (!socket?.connected) return;
  myDeviceId ??= await getDeviceId();
  socket.emit('runner:update', { deviceId: myDeviceId, name, lat, lng });
}

export async function emitRunnerLeave() {
  if (!socket?.connected) return;
  myDeviceId ??= await getDeviceId();
  socket.emit('runner:leave', { deviceId: myDeviceId });
}

export function disconnectSocket() {
  socket?.disconnect();
  socket = null;
}