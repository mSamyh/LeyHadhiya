import { lazy, Suspense } from "react";
import { Toaster as Sonner } from "@/components/ui/sonner";
import { TooltipProvider } from "@/components/ui/tooltip";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { BrowserRouter, Routes, Route } from "react-router-dom";
import { ReferenceDataProvider } from "@/contexts/ReferenceDataContext";
import Index from "./pages/Index";
import { ActivityTracker } from "@/components/ActivityTracker";

// Lazy-load secondary routes for instant initial paint & small main bundle
const Auth = lazy(() => import("./pages/Auth"));
const ResetPassword = lazy(() => import("./pages/ResetPassword"));
const Register = lazy(() => import("./pages/Register"));
const Profile = lazy(() => import("./pages/Profile"));
const RequestBlood = lazy(() => import("./pages/RequestBlood"));
const BloodRequestsPage = lazy(() => import("./pages/BloodRequestsPage"));
const History = lazy(() => import("./pages/History"));
const Admin = lazy(() => import("./pages/Admin"));
const AdminSmsBroadcast = lazy(() => import("./pages/AdminSmsBroadcast"));
const AdminQuickSms = lazy(() => import("./pages/AdminQuickSms"));
const FAQ = lazy(() => import("./pages/FAQ"));
const About = lazy(() => import("./pages/About"));
const PrivacyPolicy = lazy(() => import("./pages/PrivacyPolicy"));
const VerifyQR = lazy(() => import("./pages/VerifyQR"));
const VerifyDonor = lazy(() => import("./pages/VerifyDonor"));
const MerchantPortal = lazy(() => import("./pages/MerchantPortal"));
const Rewards = lazy(() => import("./pages/Rewards"));
const HospitalPortal = lazy(() => import("./pages/HospitalPortal"));
const BloodStock = lazy(() => import("./pages/BloodStock"));
const NotFound = lazy(() => import("./pages/NotFound"));

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 60_000,
      gcTime: 10 * 60_000,
      refetchOnWindowFocus: false,
      retry: 1,
    },
  },
});

const RouteFallback = () => (
  <div className="min-h-screen bg-background">
    <div className="h-16 border-b border-border/60 bg-card/80 px-4 flex items-center justify-between max-w-5xl mx-auto">
      <div className="flex items-center gap-2.5">
        <div className="h-9 w-9 rounded-xl skeleton-shimmer" />
        <div className="h-4 w-28 rounded-md skeleton-shimmer" />
      </div>
      <div className="h-9 w-20 rounded-xl skeleton-shimmer" />
    </div>
    <div className="container mx-auto max-w-3xl px-4 py-6 space-y-4">
      <div className="h-36 rounded-[24px] skeleton-shimmer" />
      <div className="grid grid-cols-2 gap-3">
        <div className="h-24 rounded-2xl skeleton-shimmer" />
        <div className="h-24 rounded-2xl skeleton-shimmer" />
      </div>
      <div className="h-44 rounded-2xl skeleton-shimmer" />
    </div>
  </div>
);

const App = () => (
  <QueryClientProvider client={queryClient}>
    <ReferenceDataProvider>
      <TooltipProvider>
        <Sonner />
        <BrowserRouter>
          <ActivityTracker />
          <Suspense fallback={<RouteFallback />}>
            <Routes>
              <Route path="/" element={<Index />} />
              <Route path="/auth" element={<Auth />} />
              <Route path="/reset-password" element={<ResetPassword />} />
              <Route path="/register" element={<Register />} />
              <Route path="/profile" element={<Profile />} />
              <Route path="/request-blood" element={<RequestBlood />} />
              <Route path="/blood-requests" element={<BloodRequestsPage />} />
              <Route path="/history" element={<History />} />
              <Route path="/admin" element={<Admin />} />
              <Route path="/admin/sms" element={<AdminSmsBroadcast />} />
              <Route path="/admin/quick-sms" element={<AdminQuickSms />} />
              <Route path="/faq" element={<FAQ />} />
              <Route path="/about" element={<About />} />
              <Route path="/privacy" element={<PrivacyPolicy />} />
              <Route path="/verify-qr/:voucherCode" element={<VerifyQR />} />
              <Route path="/verify-donor/:donorId" element={<VerifyDonor />} />
              <Route path="/merchant" element={<MerchantPortal />} />
              <Route path="/rewards" element={<Rewards />} />
              <Route path="/hospital" element={<HospitalPortal />} />
              <Route path="/blood-stock" element={<BloodStock />} />
              <Route path="*" element={<NotFound />} />
            </Routes>
          </Suspense>
        </BrowserRouter>
      </TooltipProvider>
    </ReferenceDataProvider>
  </QueryClientProvider>
);

export default App;
