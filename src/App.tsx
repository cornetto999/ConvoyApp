import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { lazy, Suspense } from "react";
import { BrowserRouter, Route, Routes, useMatch } from "react-router-dom";
import { Toaster as Sonner } from "@/components/ui/sonner";
import { Toaster } from "@/components/ui/toaster";
import { TooltipProvider } from "@/components/ui/tooltip";
import { AuthProvider } from "@/contexts/AuthContext";
import { AppearanceProvider } from "@/components/AppearanceProvider";
import { AppearanceControl } from "@/components/AppearanceControl";
import Index from "./pages/Index";
import Auth from "./pages/Auth";
import ResetPassword from "./pages/ResetPassword";
import ConvoyDashboard from "./pages/ConvoyDashboard";
import ConvoyMap from "./pages/ConvoyMap";
import ConvoyAlerts from "./pages/ConvoyAlerts";
import MapExamples from "./pages/MapExamples";
import NotFound from "./pages/NotFound";
import OAuthBridge from "./pages/OAuthBridge";
import { OfflineTrips, OfflineTripMap } from "./pages/OfflineTrips";

const queryClient = new QueryClient();
const GeoMapperPH = lazy(() => import("./pages/GeoMapperPH"));

function AppAppearance() {
  return useMatch("/geomapperph") ? null : <AppearanceControl />;
}

const App = () => (
  <QueryClientProvider client={queryClient}>
    <AppearanceProvider>
    <TooltipProvider>
      <Toaster />
      <Sonner />
      <BrowserRouter future={{ v7_startTransition: true, v7_relativeSplatPath: true }}>
        <AppAppearance />
        <AuthProvider>
          <Routes>
            <Route path="/" element={<Index />} />
            <Route path="/login" element={<Auth />} />
            <Route path="/reset-password" element={<ResetPassword />} />
            <Route path="/~oauth/initiate" element={<OAuthBridge />} />
            <Route path="/~oauth/complete" element={<OAuthBridge />} />
            <Route path="/geomapperph" element={<Suspense fallback={<p role="status">Loading map…</p>}><GeoMapperPH /></Suspense>} />
            <Route path="/map-examples" element={<MapExamples />} />
            <Route path="/offline" element={<OfflineTrips />} />
            <Route path="/offline/:tripId" element={<OfflineTripMap />} />
            <Route path="/convoy/:id" element={<ConvoyDashboard />} />
            <Route path="/convoy/:id/map" element={<ConvoyMap />} />
            <Route path="/convoy/:id/alerts" element={<ConvoyAlerts />} />
            <Route path="*" element={<NotFound />} />
          </Routes>
        </AuthProvider>
      </BrowserRouter>
    </TooltipProvider>
    </AppearanceProvider>
  </QueryClientProvider>
);

export default App;
