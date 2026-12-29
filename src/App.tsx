import { Toaster } from "@/components/ui/toaster";
import { Toaster as Sonner } from "@/components/ui/sonner";
import { TooltipProvider } from "@/components/ui/tooltip";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { BrowserRouter, Routes, Route, Navigate } from "react-router-dom";
import { AuthProvider } from "@/contexts/AuthContext";
import { BookingProvider } from "@/contexts/BookingContext";
import { ProtectedRoute } from "@/components/ProtectedRoute";
import { featureFlags } from "@/lib/featureFlags";
import Landing from "./pages/Landing";
import Auth from "./pages/Auth";
import ForgotPassword from "./pages/ForgotPassword";
import ResetPassword from "./pages/ResetPassword";
import Dashboard from "./pages/Dashboard";
import RoomSetup from "./pages/RoomSetup";
import Transportation from "./pages/Transportation";
import Food from "./pages/Food";
import Payments from "./pages/Payments";
import InvestorReport from "./pages/InvestorReport";
import PartnerSummary from "./pages/PartnerSummary";
import Documentation from "./pages/Documentation";
import Admin from "./pages/Admin";
import AdminInventory from "./pages/AdminInventory";
import AdminTasks from "./pages/AdminTasks";
import AdminToolbox from "./pages/AdminToolbox";
import AdminGuestDetail from "./pages/AdminGuestDetail";
import BookingSelector from "./pages/BookingSelector";
import InvitePage from "./pages/InvitePage";
import PaymentSuccess from "./pages/PaymentSuccess";
import NotFound from "./pages/NotFound";
import Terms from "./pages/Terms";
import AdminTerms from "./pages/AdminTerms";
import { loadPricing } from "@/lib/pricing";

const queryClient = new QueryClient();

// Load centralized pricing (pricing_settings table) once at startup.
// Getters fall back to defaults until this resolves.
loadPricing();

const App = () => (
  <QueryClientProvider client={queryClient}>
    <AuthProvider>
      <BookingProvider>
        <TooltipProvider>
          <Toaster />
          <Sonner />
          <BrowserRouter>
            <Routes>
              <Route path="/" element={<Landing />} />
              <Route path="/auth" element={<Auth />} />
              <Route path="/forgot-password" element={<ForgotPassword />} />
              <Route path="/reset-password" element={<ResetPassword />} />
              <Route path="/invite/:token" element={<InvitePage />} />
              <Route path="/investors/:token" element={<InvestorReport />} />
              <Route path="/partner/:token" element={<PartnerSummary />} />
              <Route path="/payment-success" element={<PaymentSuccess />} />
              <Route path="/terms" element={<Terms />} />
              <Route path="/terms/:version" element={<Terms />} />
              {/* Protected routes - require authentication */}
              <Route path="/bookings" element={<BookingSelector />} />
              <Route path="/dashboard" element={<Dashboard />} />
              <Route path="/payments" element={<Payments />} />
              <Route path="/room-setup" element={
                <ProtectedRoute>
                  <RoomSetup />
                </ProtectedRoute>
              } />
              <Route path="/transportation" element={
                <ProtectedRoute>
                  <Transportation />
                </ProtectedRoute>
              } />
              <Route path="/food" element={
                <ProtectedRoute>
                  <Food />
                </ProtectedRoute>
              } />
              <Route path="/documentation" element={
                featureFlags.showDocumentation ? (
                  <ProtectedRoute>
                    <Documentation />
                  </ProtectedRoute>
                ) : (
                  <Navigate to="/dashboard" replace />
                )
              } />
              <Route path="/admin" element={<Admin />} />
              <Route path="/admin/guest/:guestId" element={<AdminGuestDetail />} />
              <Route path="/admin/inventory" element={<AdminInventory />} />
              <Route path="/admin/tasks" element={<AdminTasks />} />
              <Route path="/admin/toolbox" element={<AdminToolbox />} />
              <Route path="/admin/terms" element={<AdminTerms />} />
              <Route path="/admin/:section" element={<Admin />} />
              {/* Legacy route redirect */}
              <Route path="/setup" element={
                <ProtectedRoute>
                  <RoomSetup />
                </ProtectedRoute>
              } />
              {/* ADD ALL CUSTOM ROUTES ABOVE THE CATCH-ALL "*" ROUTE */}
              <Route path="*" element={<NotFound />} />
            </Routes>
          </BrowserRouter>
        </TooltipProvider>
      </BookingProvider>
    </AuthProvider>
  </QueryClientProvider>
);

export default App;
