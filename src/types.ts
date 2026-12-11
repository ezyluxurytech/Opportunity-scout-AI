export type AccountRole = 'investor' | 'owner' | 'admin' | 'scout';

export type OpportunityCategory = 'Business' | 'Ideas' | 'Talent';

export type VerificationStatus = 'Sample Listing' | 'Pending Review' | 'Verified' | 'Needs Info';

export interface OpportunityDocument {
  id: string;
  title: string;
  type: string;
  size: string;
  updatedAt: string;
  summary: string;
  accessLevel: 'Public Preview' | 'Available Upon Request';
}

export interface AIAnalysisData {
  summary: string;
  suggestedCategory: string;
  missingInformation: string[];
  reviewQuestions: string[];
  analysisDate: string;
  investmentThesis?: string;
  riskConsiderations?: string[];
}

export interface Opportunity {
  id: string;
  ownerId?: string;
  title: string;
  category: OpportunityCategory;
  sector: string;
  location: string;
  stage: string;
  verification: VerificationStatus;
  isSampleData: boolean;
  shortDescription: string;
  fullDescription: string;
  background: string;
  goalsAndRequirements: string;
  image: string;
  coverImagePath?: string;
  imageAlt: string;
  ownerName: string;
  ownerLocation: string;
  ownerAvatar: string;
  ownerBio: string;
  ownerPrivacyMode: 'public' | 'protected';
  fundingTarget: string;
  metrics: { label: string; value: string }[];
  milestones: { title: string; status: 'Completed' | 'In Progress' | 'Upcoming'; date: string }[];
  documents: OpportunityDocument[];
  aiAnalysis: AIAnalysisData;
  createdAt: string;
}

export interface InterestRequest {
  id: string;
  opportunityId: string;
  opportunityTitle: string;
  investorName: string;
  investorOrg: string;
  ownerName: string;
  message: string;
  ticketSize: string;
  status: 'Pending' | 'Accepted' | 'Declined';
  createdAt: string;
}

export interface ChatMessage {
  id: string;
  sender: 'me' | 'them';
  senderName: string;
  text: string;
  timestamp: string;
  attachment?: string;
  attachmentId?: string;
}

export interface Conversation {
  id: string;
  partnerName: string;
  partnerInitials?: string;
  partnerAvatar?: string;
  online: boolean;
  lastSeen: string;
  opportunityId: string;
  opportunityTitle: string;
  opportunityImage: string;
  messages: ChatMessage[];
}

export interface PlatformUser {
  id: string;
  name: string;
  email: string;
  role: AccountRole;
  location: string;
  status: 'Active' | 'Pending Verification' | 'Suspended';
  joinedAt: string;
}

export interface UserProfile {
  name: string;
  email: string;
  role: AccountRole;
  organization: string;
  location: string;
  avatarUrl?: string;
  focusSectors: string[];
  preferredLocations: string[];
  ticketRange: string;
  plan:
    | 'Free'
    | 'Free Investor'
    | 'Investor Premium'
    | 'Investor Enterprise'
    | 'Owner Free'
    | 'Owner Starter'
    | 'Owner Growth'
    | 'Owner Enterprise';
}

export interface UserNotification {
  id: string;
  type: string;
  title: string;
  body: string;
  actionUrl?: string;
  isRead: boolean;
  createdAt: string;
}
