import React from 'react';
import { Routes, Route, Navigate } from 'react-router-dom';
import { Helmet } from 'react-helmet';
import { Toaster } from '@/components/ui/toaster';
import { AuthProvider } from '@/contexts/SupabaseAuthContext';
import LandingPage from '@/pages/LandingPage';
import AuthPage from '@/pages/AuthPage';
import AuthCallbackPage from '@/pages/AuthCallbackPage';
import ResetPassword from '@/pages/Reset-password';
import RequestReset from '@/pages/RequestReset';
import SettingsPage from '@/pages/SettingsPage';
import ProtectedRoute from '@/components/auth/ProtectedRoute';
import { usePlatformReferrals } from '@/hooks/usePlatformReferrals';
import { AuthLinkErrorRedirect } from '@/components/auth/AuthLinkErrorRedirect';
import { Layout } from '@/components/layout/Layout';
import FeaturesPage from '@/pages/FeaturesPage';
import PricingPage from '@/pages/PricingPage';
import AboutPage from '@/pages/AboutPage';
import FaqPage from '@/pages/FaqPage';
import PrivacyPolicyPage from '@/pages/PrivacyPolicyPage';
import TermsOfServicePage from '@/pages/TermsOfServicePage';
import CookiePolicyPage from '@/pages/CookiePolicyPage';
import RefundPolicyPage from '@/pages/RefundPolicyPage';
import NotFoundPage from '@/pages/NotFoundPage';
import CookieConsentBanner from '@/components/CookieConsentBanner';
import HomePage from '@/pages/HomePage';
import SearchPage from '@/pages/SearchPage';
import StoreDetailPage from '@/pages/StoreDetailPage';
import ComparePage from '@/pages/ComparePage';
import StrategyPage from '@/pages/StrategyPage';
import SavedStrategiesPage from '@/pages/SavedStrategiesPage';
import WalletPage from '@/pages/WalletPage';
import AlertsPage from '@/pages/AlertsPage';
import LibraryPage from '@/pages/LibraryPage';
import EbookPage from '@/pages/EbookPage';
import EmailUnsubscribePage from '@/pages/EmailUnsubscribePage';
import AdminHotDealsPage from '@/pages/AdminHotDealsPage';
import AdminPlatformChangesPage from '@/pages/AdminPlatformChangesPage';
import AdminRatesPage from '@/pages/AdminRatesPage';
import MilesPage from '@/pages/MilesPage';
import CashbackPage from '@/pages/CashbackPage';
import HotDealsPage from '@/pages/HotDealsPage';
import MenuPage from '@/pages/MenuPage';
import SubscriptionSuccessPage from '@/pages/SubscriptionSuccessPage';
import OnboardingPage from '@/pages/OnboardingPage';
import ProfilePage from '@/pages/ProfilePage';
import ContactPage from '@/pages/ContactPage';
import AppsPage from '@/pages/AppsPage';
import StrategyLibraryPage from '@/pages/StrategyLibraryPage';
import CalculatorPage from '@/pages/CalculatorPage';
import BanksPage from '@/pages/BanksPage';
import CardsPage from '@/pages/CardsPage';
import SupermarketDealsPage from '@/pages/SupermarketDealsPage';
import GiftCardDealsPage from '@/pages/GiftCardDealsPage';
import PlaybookPage from '@/pages/PlaybookPage';
import PlatformsLearnPage from '@/pages/PlatformsLearnPage';
import Maintenance from '@/pages/Maintenance';
import { DisplaySettingsBoot } from '@/components/DisplaySettingsBoot';
import { I18nProvider } from '@/lib/i18n';

function AppContent() {
  // Referral links and codes from the database, read once at the start
  // so every "Open" button has them (lib/affiliateLinks.js; handover
  // "testes reais", 24/11/2026, task 2).
  usePlatformReferrals();
  return (
    <Routes>
      <Route element={<Layout />}>
        <Route path="/" element={<LandingPage />} />
        {/* OAuth callback — Supabase redirects here after Google login */}
        <Route path="/auth/callback" element={<AuthCallbackPage />} />
        {/* Password reset flow */}
        <Route path="/auth/request-reset" element={<RequestReset />} />
        <Route path="/reset-password" element={<ResetPassword />} />
        <Route path="/auth/:mode" element={<AuthPage />} />
        <Route path="/features" element={<FeaturesPage />} />
        <Route path="/pricing" element={<PricingPage />} />
        <Route path="/about" element={<AboutPage />} />
        <Route path="/faq" element={<FaqPage />} />
        <Route path="/contact" element={<ContactPage />} />
        <Route path="/apps" element={
          <ProtectedRoute>
            <AppsPage />
          </ProtectedRoute>
        } />
        <Route path="/privacy-policy" element={<PrivacyPolicyPage />} />
        <Route path="/terms-of-service" element={<TermsOfServicePage />} />
        <Route path="/cookie-policy" element={<CookiePolicyPage />} />
        <Route path="/refund-policy" element={<RefundPolicyPage />} />
        <Route path="/home" element={
          <ProtectedRoute>
            <HomePage />
          </ProtectedRoute>
        } />
        <Route path="/search" element={
          <ProtectedRoute>
            <SearchPage />
          </ProtectedRoute>
        } />
        <Route path="/store/:storeId" element={
          <ProtectedRoute>
            <StoreDetailPage />
          </ProtectedRoute>
        } />
        <Route path="/compare" element={
          <ProtectedRoute>
            <ComparePage />
          </ProtectedRoute>
        } />
        <Route path="/strategy" element={
          <ProtectedRoute>
            <StrategyPage />
          </ProtectedRoute>
        } />
        <Route path="/strategies" element={
          <ProtectedRoute>
            <StrategyLibraryPage />
          </ProtectedRoute>
        } />
        <Route path="/calculator" element={
          <ProtectedRoute>
            <CalculatorPage />
          </ProtectedRoute>
        } />
        <Route path="/banks" element={
          <ProtectedRoute>
            <BanksPage />
          </ProtectedRoute>
        } />
        <Route path="/cards" element={
          <ProtectedRoute>
            <CardsPage />
          </ProtectedRoute>
        } />
        {/* requirePremiumStrict: not available during free trial,
            paid-only features that define the upgrade pitch. */}
        <Route path="/saved-strategies" element={
          <ProtectedRoute requirePremiumStrict>
            <SavedStrategiesPage />
          </ProtectedRoute>
        } />
        <Route path="/wallet" element={
          <ProtectedRoute requirePremiumStrict>
            <WalletPage />
          </ProtectedRoute>
        } />
        <Route path="/alerts" element={
          <ProtectedRoute requirePremiumStrict>
            <AlertsPage />
          </ProtectedRoute>
        } />
        {/* The library and the ebook (handover 26/11/2026): signed-in users
            on any plan see the library; the book's contents and chapter 1
            are open to everyone, chapters 2+ only to subscribers (the
            database decides, migration 0053). */}
        <Route path="/library" element={
          <ProtectedRoute requirePremium={false}>
            <LibraryPage />
          </ProtectedRoute>
        } />
        {/* "Turn off" links of the daily email: no sign-in (11/12/2026). */}
        <Route path="/email/unsubscribe" element={<EmailUnsubscribePage />} />
        <Route path="/library/:slug" element={<EbookPage />} />
        <Route path="/library/:slug/:chapter" element={<EbookPage />} />
        <Route path="/admin/hot-deals" element={
          <ProtectedRoute>
            <AdminHotDealsPage />
          </ProtectedRoute>
        } />
        <Route path="/admin/platform-changes" element={
          <ProtectedRoute>
            <AdminPlatformChangesPage />
          </ProtectedRoute>
        } />
        <Route path="/admin/rates" element={
          <ProtectedRoute>
            <AdminRatesPage />
          </ProtectedRoute>
        } />
        <Route path="/miles" element={
          <ProtectedRoute>
            <MilesPage />
          </ProtectedRoute>
        } />
        <Route path="/cashback" element={
          <ProtectedRoute>
            <CashbackPage />
          </ProtectedRoute>
        } />
        <Route path="/hot-deals" element={
          <ProtectedRoute>
            <HotDealsPage />
          </ProtectedRoute>
        } />
        <Route path="/playbook" element={
          <ProtectedRoute>
            <PlaybookPage />
          </ProtectedRoute>
        } />
        <Route path="/learn/platforms" element={
          <ProtectedRoute requirePremium={false}>
            <PlatformsLearnPage />
          </ProtectedRoute>
        } />
        <Route path="/deals/supermarket" element={
          <ProtectedRoute>
            <SupermarketDealsPage />
          </ProtectedRoute>
        } />
        <Route path="/deals/gift-cards" element={
          <ProtectedRoute>
            <GiftCardDealsPage />
          </ProtectedRoute>
        } />
        <Route path="/menu" element={
          <ProtectedRoute requirePremium={false}>
            <MenuPage />
          </ProtectedRoute>
        } />
        {/* /subscription/success is PUBLIC: pay-first visitors hit it
            after Stripe Checkout before their Supabase account exists. */}
        <Route path="/subscription/success" element={<SubscriptionSuccessPage />} />
        <Route path="/onboarding" element={
          <ProtectedRoute requireOnboarding={false} requirePremium={false}>
            <OnboardingPage />
          </ProtectedRoute>
        } />
        <Route path="/dashboard" element={<Navigate to="/home" replace />} />
        <Route path="/profile" element={
          <ProtectedRoute requirePremium={false}>
            <ProfilePage />
          </ProtectedRoute>
        } />
        <Route path="/settings" element={
          <ProtectedRoute requirePremium={false}>
            <SettingsPage />
          </ProtectedRoute>
        } />
        <Route path="*" element={<NotFoundPage />} />
      </Route>
    </Routes>
  );
}

// ┌──────────────────────────────────────────────────────────────────┐
// │  MAINTENANCE_MODE                                                │
// │                                                                  │
// │  Set to false to bring the public site back online. When true,   │
// │  every URL (including /pricing, /auth, /home) renders the        │
// │  Maintenance page. Auth providers + routing are skipped entirely │
// │  so no analytics fire and no Supabase calls happen for visitors. │
// └──────────────────────────────────────────────────────────────────┘
// 🚀 LIVE — 2026-06-29. Site is public. Flip back to true ONLY for
// emergency maintenance (data corruption, prod migration in progress,
// etc.). Always do that via PR so the chain of custody is auditable.
const MAINTENANCE_MODE = false;

function App() {
  if (MAINTENANCE_MODE) {
    return <Maintenance />;
  }

  return (
    <AuthProvider>
      <I18nProvider>
        <DisplaySettingsBoot />
        <Helmet>
          <title>SnapGain - Smart Comparison App</title>
          <meta name="description" content="Compare cashback, points, and gift cards across UK platforms, with rates checked daily. Find the best way to pay and maximise your rewards on every purchase." />
        </Helmet>
        <Toaster />
        <AuthLinkErrorRedirect />
        <AppContent />
        <CookieConsentBanner />
      </I18nProvider>
    </AuthProvider>
  );
}

export default App;