import { useEffect } from 'react';
import { findServiceById } from '../data/portalServices';
import type { AppView, AuthMode } from '../types';

const DEFAULT_TITLE = 'OnlineEarning — Verified Micro-Tasks, Gmail Store & Instant Bank Payouts';
const DEFAULT_DESC =
  'Complete verified Gmail & image tasks, access the ₹25 Pre-Verified Gmail Buyer Store with instant UPI verification, track the 100-Box Daily Desk, and withdraw directly to your bank.';

function upsertMeta(attr: 'name' | 'property', key: string, content: string): void {
  let el = document.querySelector(`meta[${attr}="${key}"]`) as HTMLMetaElement | null;
  if (!el) {
    el = document.createElement('meta');
    el.setAttribute(attr, key);
    document.head.appendChild(el);
  }
  el.setAttribute('content', content);
}

function upsertCanonical(href: string): void {
  let link = document.querySelector('link[rel="canonical"]') as HTMLLinkElement | null;
  if (!link) {
    link = document.createElement('link');
    link.setAttribute('rel', 'canonical');
    document.head.appendChild(link);
  }
  link.setAttribute('href', href);
}

/** Keeps document title, meta description, Open Graph tags, and canonical URL synced in background. */
export function useBackgroundSeo(
  view: AppView,
  previewServiceId: string | null,
  authMode: AuthMode
): void {
  useEffect(() => {
    const baseUrl = 'https://onlineearning.cv';
    let title = DEFAULT_TITLE;
    let description = DEFAULT_DESC;
    let canonical = `${baseUrl}/`;

    if (view === 'landing' && previewServiceId) {
      const svc = findServiceById(previewServiceId);
      if (svc) {
        title = `${svc.title} — How It Works & Payout Guide | OnlineEarning`;
        description = `${svc.overviewHeadline}. ${svc.description}`;
        canonical = `${baseUrl}/?service=${encodeURIComponent(svc.id)}`;
      }
    } else if (view === 'services') {
      title = 'Available Micro-Tasks & Earning Campaigns | OnlineEarning';
      description = 'Browse active Gmail, image proof, social share, and daily login tasks on OnlineEarning.';
      canonical = `${baseUrl}/services`;
    } else if (view === 'notices') {
      title = 'Official Notice Board & Release Updates | OnlineEarning';
      description = 'Latest announcements, payout updates, and Android APK release notes from OnlineEarning.';
      canonical = `${baseUrl}/notices`;
    } else if (view === 'faq') {
      title = 'Frequently Asked Questions, Limits & Payout Rules | OnlineEarning';
      description = 'Answers on minimum ₹25 bank withdrawals, 25% tax transparency, Buyer Store UPI orders, and tasks.';
      canonical = `${baseUrl}/faq`;
    } else if (view === 'about') {
      title = 'About OnlineEarning Verified Digital Portal Hub';
      description = 'Learn how OnlineEarning powers task earners and verified buyers under one secure Single Sign-On platform.';
      canonical = `${baseUrl}/about`;
    } else if (view === 'contact') {
      title = 'Contact Support & Official Channels | OnlineEarning';
      description = 'Reach the OnlineEarning support desk for task reviews, payment reconciliation, or account assistance.';
      canonical = `${baseUrl}/contact`;
    } else if (view === 'privacy') {
      title = 'Privacy Policy | OnlineEarning';
      canonical = `${baseUrl}/privacy`;
    } else if (view === 'terms') {
      title = 'Terms of Service | OnlineEarning';
      canonical = `${baseUrl}/terms`;
    } else if (view === 'auth') {
      title =
        authMode === 'signup'
          ? 'Create Free Account — Single Sign-On | OnlineEarning'
          : 'Sign In to Your Portal Workspace | OnlineEarning';
      canonical = authMode === 'signup' ? `${baseUrl}/register` : `${baseUrl}/login`;
    } else if (view === 'dashboard') {
      title = 'Member Workspace Dashboard | OnlineEarning';
      canonical = `${baseUrl}/dashboard`;
    } else if (view === 'admin') {
      title = 'Administrator Security Portal | OnlineEarning';
      canonical = `${baseUrl}/admin`;
    }

    document.title = title;
    upsertMeta('name', 'description', description);
    upsertMeta('property', 'og:title', title);
    upsertMeta('property', 'og:description', description);
    upsertMeta('property', 'og:url', canonical);
    upsertMeta('name', 'twitter:title', title);
    upsertMeta('name', 'twitter:description', description);
    upsertCanonical(canonical);
  }, [view, previewServiceId, authMode]);
}
