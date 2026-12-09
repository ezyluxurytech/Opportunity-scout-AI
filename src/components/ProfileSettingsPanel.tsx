import React, { useEffect, useRef, useState } from 'react';
import { Camera, CheckCircle2, Loader2 } from 'lucide-react';
import { UserProfile } from '../types';
import { SafeImage } from './SafeImage';
import { USER_AVATAR_ALLOWED_MIME_TYPES, USER_AVATAR_MAX_BYTES } from '../services/supabaseData';

export interface ProfileUpdatePayload {
  name?: string;
  organization?: string;
  location?: string;
}

interface ProfileSettingsPanelProps {
  title: string;
  user: UserProfile;
  fallbackAvatar: string;
  subtitleExtra?: string;
  darkMode: boolean;
  darkModeLabels?: { light: string; dark: string };
  onToggleDarkMode: () => void;
  onUpdateProfile: (updates: ProfileUpdatePayload) => Promise<void>;
  onUploadAvatar: (file: File) => Promise<string>;
}

const ALLOWED_AVATAR_SET = new Set<string>(USER_AVATAR_ALLOWED_MIME_TYPES);

export const ProfileSettingsPanel: React.FC<ProfileSettingsPanelProps> = ({
  title,
  user,
  fallbackAvatar,
  subtitleExtra,
  darkMode,
  darkModeLabels = { light: 'Light Ivory Mode', dark: 'Dark Espresso Mode' },
  onToggleDarkMode,
  onUpdateProfile,
  onUploadAvatar,
}) => {
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const [fullName, setFullName] = useState(user.name);
  const [organization, setOrganization] = useState(user.organization);
  const [location, setLocation] = useState(user.location);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);

  const [isUploadingAvatar, setIsUploadingAvatar] = useState(false);
  const [isSavingProfile, setIsSavingProfile] = useState(false);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  useEffect(() => {
    setFullName(user.name);
    setOrganization(user.organization);
    setLocation(user.location);
  }, [user.name, user.organization, user.location]);

  useEffect(() => {
    return () => {
      if (previewUrl) {
        URL.revokeObjectURL(previewUrl);
      }
    };
  }, [previewUrl]);

  const activeAvatarSrc = previewUrl || user.avatarUrl || fallbackAvatar;

  const handleAvatarChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    setErrorMessage(null);
    setStatusMessage(null);

    const normalizedMime = (file.type || '').trim().toLowerCase();
    if (!normalizedMime || !ALLOWED_AVATAR_SET.has(normalizedMime)) {
      setErrorMessage('Please choose a JPEG, PNG, or WebP image.');
      return;
    }
    if (file.size <= 0) {
      setErrorMessage('Selected image file cannot be empty.');
      return;
    }
    if (file.size > USER_AVATAR_MAX_BYTES) {
      setErrorMessage('Profile picture must be 2 MB or smaller.');
      return;
    }

    const objectUrl = URL.createObjectURL(file);
    setPreviewUrl((prev) => {
      if (prev) URL.revokeObjectURL(prev);
      return objectUrl;
    });

    setIsUploadingAvatar(true);
    try {
      await onUploadAvatar(file);
      setPreviewUrl((prev) => {
        if (prev) URL.revokeObjectURL(prev);
        return null;
      });
      setStatusMessage('Profile picture updated.');
    } catch (err: unknown) {
      setPreviewUrl((prev) => {
        if (prev) URL.revokeObjectURL(prev);
        return null;
      });
      setErrorMessage(
        err instanceof Error ? err.message : 'Unable to upload profile picture. Please try again.'
      );
    } finally {
      setIsUploadingAvatar(false);
    }
  };

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isSavingProfile) return;

    setErrorMessage(null);
    setStatusMessage(null);

    const trimmedName = fullName.trim();
    if (trimmedName.length < 2) {
      setErrorMessage('Full name must be at least 2 characters.');
      return;
    }

    setIsSavingProfile(true);
    try {
      await onUpdateProfile({
        name: trimmedName,
        organization: organization.trim(),
        location: location.trim(),
      });
      setStatusMessage('Profile details saved.');
    } catch (err: unknown) {
      setErrorMessage(
        err instanceof Error ? err.message : 'Unable to update profile. Please try again.'
      );
    } finally {
      setIsSavingProfile(false);
    }
  };

  return (
    <section className="max-w-xl bg-light-surface-container-lowest dark:bg-dark-surface-container border border-light-outline-variant dark:border-dark-outline-variant rounded-md p-8 flex flex-col gap-6">
      <h1 className="font-headline text-headline-md text-light-on-surface dark:text-dark-on-surface">
        {title}
      </h1>

      {/* Avatar Upload Header */}
      <div className="flex flex-wrap items-center gap-5">
        <div className="relative shrink-0">
          <SafeImage
            src={activeAvatarSrc}
            alt={user.name}
            fallbackTitle={user.name}
            className="w-20 h-20 rounded-full object-cover border-2 border-light-outline-variant dark:border-dark-outline-variant"
          />
          <button
            type="button"
            disabled={isUploadingAvatar}
            onClick={() => fileInputRef.current?.click()}
            aria-label="Upload profile picture"
            className="absolute -bottom-1 -right-1 w-8 h-8 rounded-full bg-light-primary text-light-on-primary border-2 border-light-surface-container-lowest dark:border-dark-surface-container flex items-center justify-center shadow-sm hover:opacity-90 cursor-pointer disabled:opacity-60"
          >
            {isUploadingAvatar ? (
              <Loader2 className="w-4 h-4 animate-spin" />
            ) : (
              <Camera className="w-4 h-4" />
            )}
          </button>
          <input
            ref={fileInputRef}
            type="file"
            accept="image/jpeg,image/png,image/webp,.jpg,.jpeg,.png,.webp"
            onChange={handleAvatarChange}
            className="hidden"
          />
        </div>

        <div className="flex-1 min-w-[200px] flex flex-col gap-1">
          <p className="text-title-lg text-light-on-surface dark:text-dark-on-surface">
            {user.name}
          </p>
          <p className="text-body-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">
            {user.email}
          </p>
          {subtitleExtra && (
            <p className="text-body-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">
              {subtitleExtra}
            </p>
          )}
          <div className="pt-1.5 flex flex-wrap items-center gap-3">
            <button
              type="button"
              disabled={isUploadingAvatar}
              onClick={() => fileInputRef.current?.click()}
              className="px-3.5 py-1.5 rounded border border-light-outline-variant dark:border-dark-outline-variant bg-light-surface-container-low dark:bg-dark-surface-container-low text-label-md text-light-on-surface dark:text-dark-on-surface hover:border-light-primary transition-colors cursor-pointer disabled:opacity-60"
            >
              {isUploadingAvatar ? 'Uploading...' : 'Change Photo'}
            </button>
            <span className="text-body-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">
              JPEG, PNG, or WebP · Max 2 MB
            </span>
          </div>
        </div>
      </div>

      {errorMessage && (
        <div
          role="alert"
          className="rounded-md bg-light-error-container border border-light-error/40 px-4 py-3 text-body-sm text-light-on-error-container"
        >
          {errorMessage}
        </div>
      )}

      {statusMessage && (
        <div
          role="status"
          className="rounded-md bg-success-container border border-success/40 px-4 py-3 text-body-sm text-on-success-container flex items-center gap-2"
        >
          <CheckCircle2 className="w-4 h-4 shrink-0" />
          <span>{statusMessage}</span>
        </div>
      )}

      {/* Editable Profile Details */}
      <form
        onSubmit={handleSaveProfile}
        className="pt-5 border-t border-light-outline-variant dark:border-dark-outline-variant flex flex-col gap-4"
      >
        <label className="flex flex-col gap-1.5">
          <span className="text-label-md text-light-on-surface dark:text-dark-on-surface">
            Full Name
          </span>
          <input
            type="text"
            required
            minLength={2}
            disabled={isSavingProfile}
            value={fullName}
            onChange={(e) => setFullName(e.target.value)}
            placeholder="Your full name"
            className="px-3.5 py-2.5 rounded bg-light-surface-container-low dark:bg-dark-surface-container-low border border-light-outline-variant dark:border-dark-outline-variant text-body-md text-light-on-surface dark:text-dark-on-surface focus:border-light-primary focus:ring-1 focus:ring-light-primary outline-none"
          />
        </label>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <label className="flex flex-col gap-1.5">
            <span className="text-label-md text-light-on-surface dark:text-dark-on-surface">
              Organization
            </span>
            <input
              type="text"
              disabled={isSavingProfile}
              value={organization}
              onChange={(e) => setOrganization(e.target.value)}
              placeholder="Company or fund name"
              className="px-3.5 py-2.5 rounded bg-light-surface-container-low dark:bg-dark-surface-container-low border border-light-outline-variant dark:border-dark-outline-variant text-body-md text-light-on-surface dark:text-dark-on-surface focus:border-light-primary focus:ring-1 focus:ring-light-primary outline-none"
            />
          </label>

          <label className="flex flex-col gap-1.5">
            <span className="text-label-md text-light-on-surface dark:text-dark-on-surface">
              Location
            </span>
            <input
              type="text"
              disabled={isSavingProfile}
              value={location}
              onChange={(e) => setLocation(e.target.value)}
              placeholder="City, Country"
              className="px-3.5 py-2.5 rounded bg-light-surface-container-low dark:bg-dark-surface-container-low border border-light-outline-variant dark:border-dark-outline-variant text-body-md text-light-on-surface dark:text-dark-on-surface focus:border-light-primary focus:ring-1 focus:ring-light-primary outline-none"
            />
          </label>
        </div>

        <div className="flex justify-end pt-1">
          <button
            type="submit"
            disabled={isSavingProfile}
            className="px-5 py-2.5 rounded bg-light-primary text-light-on-primary text-label-lg cursor-pointer hover:opacity-95 disabled:opacity-60"
          >
            {isSavingProfile ? 'Saving Changes...' : 'Save Profile'}
          </button>
        </div>
      </form>

      {/* Appearance Setting */}
      <div className="pt-4 border-t border-light-outline-variant dark:border-dark-outline-variant flex items-center justify-between gap-4">
        <span className="text-body-md text-light-on-surface dark:text-dark-on-surface">
          Appearance Theme
        </span>
        <button
          type="button"
          onClick={onToggleDarkMode}
          className="px-4 py-2 rounded border border-light-outline-variant dark:border-dark-outline-variant bg-light-surface-container-low dark:bg-dark-surface-container-low text-label-lg text-light-on-surface dark:text-dark-on-surface cursor-pointer"
        >
          {darkMode ? darkModeLabels.light : darkModeLabels.dark}
        </button>
      </div>
    </section>
  );
};
