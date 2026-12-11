
import axios from "axios";

// Production Backend URL
export const API =
  import.meta.env.VITE_API_URL ||
  "https://backend-beryl-six-76.vercel.app/api";

export const BACKEND =
  "https://backend-beryl-six-76.vercel.app";

export const PUBLIC_APP_URL =
  import.meta.env.VITE_PUBLIC_APP_URL ||
  window.location.origin;

const api = axios.create({
  baseURL: API,
  headers: {
    "Content-Type": "application/json",
  },
});

api.interceptors.request.use((config) => {
  const token = localStorage.getItem("digitalvendor_token");

  if (token) {
    config.headers.Authorization = `Bearer ${token}`;
  }

  return config;
});

export default api;
