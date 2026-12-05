import type { FC } from 'react';

type GoodsArtProps = {
  id: number;
  className?: string;
};

export const GoodsArt: FC<GoodsArtProps> = ({ id, className = 'kasir-good-svg' }) => {
  switch (id) {
    case 0:
      return (
        <svg className={className} viewBox="0 0 48 48" fill="none" aria-hidden="true">
          <ellipse cx="24" cy="43" rx="13" ry="2.6" fill="#CBD5E1" />
          <path d="M15 16L20 7H28L33 16V39C33 40.7 31.7 42 30 42H18C16.3 42 15 40.7 15 39V16Z" fill="#FFFFFF" stroke="#1E293B" strokeWidth="2.4" strokeLinejoin="round" />
          <path d="M19.5 7H28.5V10.5H19.5V7Z" fill="#93C5FD" stroke="#1E293B" strokeWidth="2" strokeLinejoin="round" />
          <path d="M15 16H33V26H15V16Z" fill="#3B82F6" />
          <path d="M27.5 16H33V41H27.5V16Z" fill="#DBEAFE" opacity="0.55" />
          <path d="M15 16L20 10.5H28L33 16H15Z" fill="#BFDBFE" stroke="#1E293B" strokeWidth="2.2" strokeLinejoin="round" />
          <path d="M24 21.5C24 21.5 28.2 26.8 28.2 30.2C28.2 32.6 26.3 34.4 24 34.4C21.7 34.4 19.8 32.6 19.8 30.2C19.8 26.8 24 21.5 24 21.5Z" fill="#EFF6FF" stroke="#1D4ED8" strokeWidth="2" strokeLinejoin="round" />
          <path d="M22.2 29.8C22.2 28.6 22.8 27.2 23.6 26" stroke="#FFFFFF" strokeWidth="1.6" strokeLinecap="round" />
        </svg>
      );
    case 1:
      return (
        <svg className={className} viewBox="0 0 48 48" fill="none" aria-hidden="true">
          <ellipse cx="24" cy="41.5" rx="16.5" ry="2.8" fill="#CBD5E1" />
          <path d="M9 24C9 15.8 15.5 11 24 11C32.5 11 39 15.8 39 24C39 26.6 37.6 28.3 36 29.1V37C36 39.2 34.2 41 32 41H16C13.8 41 12 39.2 12 37V29.1C10.4 28.3 9 26.6 9 24Z" fill="#D97706" stroke="#1E293B" strokeWidth="2.4" strokeLinejoin="round" />
          <path d="M12.5 24.5C12.5 18 17.5 14.2 24 14.2C30.5 14.2 35.5 18 35.5 24.5C35.5 26.4 34.2 27.6 33 28.1V36.5C33 37.6 32.1 38.5 31 38.5H17C15.9 38.5 15 37.6 15 36.5V28.1C13.8 27.6 12.5 26.4 12.5 24.5Z" fill="#FEF3C7" />
          <path d="M15 21C16.8 18 19.8 16.5 24 16.5C28.2 16.5 31.2 18 33 21" stroke="#F59E0B" strokeWidth="2.2" strokeLinecap="round" />
          <path d="M19 25.5L22.5 22M25.5 25.5L29 22" stroke="#D97706" strokeWidth="2" strokeLinecap="round" />
          <circle cx="20" cy="31.5" r="1.2" fill="#EAB308" />
          <circle cx="26.5" cy="33" r="1.4" fill="#EAB308" />
          <circle cx="28" cy="28.5" r="1" fill="#EAB308" />
        </svg>
      );
    case 2:
      return (
        <svg className={className} viewBox="0 0 48 48" fill="none" aria-hidden="true">
          <ellipse cx="24" cy="42" rx="12.5" ry="2.6" fill="#CBD5E1" />
          <path d="M24 15.5C24 12 25.4 9.5 27.5 8" stroke="#78350F" strokeWidth="2.8" strokeLinecap="round" />
          <path d="M25.5 12C28 8 33.5 7.5 36 10.5C33.5 14 28.8 14.8 25.5 12Z" fill="#22C55E" stroke="#1E293B" strokeWidth="2" strokeLinejoin="round" />
          <path d="M24 16C20.5 13.8 14.5 14.5 11.8 19.5C9.2 24.4 10.4 33 15.5 38.4C18 41 21 41.4 24 39.6C27 41.4 30 41 32.5 38.4C37.6 33 38.8 24.4 36.2 19.5C33.5 14.5 27.5 13.8 24 16Z" fill="#EF4444" stroke="#1E293B" strokeWidth="2.4" strokeLinejoin="round" />
          <path d="M32 19.5C34.5 23.5 34.4 31 30.2 36.2" stroke="#B91C1C" strokeWidth="2.6" strokeLinecap="round" opacity="0.45" />
          <path d="M16.5 21C15 23.2 14.8 26.2 15.6 28.5" stroke="#FCA5A5" strokeWidth="2.8" strokeLinecap="round" />
          <circle cx="18.2" cy="18.5" r="1.5" fill="#FEE2E2" />
        </svg>
      );
    case 3:
      return (
        <svg className={className} viewBox="0 0 48 48" fill="none" aria-hidden="true">
          <ellipse cx="24" cy="42" rx="17" ry="2.6" fill="#CBD5E1" />
          <rect x="7" y="21" width="34" height="18" rx="4" fill="#D6C29F" stroke="#1E293B" strokeWidth="2.3" />
          <ellipse cx="15" cy="20" rx="5.2" ry="7.2" fill="#FFFBEB" stroke="#1E293B" strokeWidth="2.1" />
          <ellipse cx="24" cy="18.5" rx="5.2" ry="7.4" fill="#FEF3C7" stroke="#1E293B" strokeWidth="2.1" />
          <ellipse cx="33" cy="20" rx="5.2" ry="7.2" fill="#FFFBEB" stroke="#1E293B" strokeWidth="2.1" />
          <path d="M13.3 17.2C13.6 15.5 14.5 14.5 15.4 14.2" stroke="#FFFFFF" strokeWidth="1.8" strokeLinecap="round" />
          <path d="M22.3 15.6C22.6 14 23.5 13 24.4 12.7" stroke="#FFFFFF" strokeWidth="1.8" strokeLinecap="round" />
          <path d="M31.3 17.2C31.6 15.5 32.5 14.5 33.4 14.2" stroke="#FFFFFF" strokeWidth="1.8" strokeLinecap="round" />
          <path d="M7 25.5H41V35C41 37.2 39.2 39 37 39H11C8.8 39 7 37.2 7 35V25.5Z" fill="#C4AD87" stroke="#1E293B" strokeWidth="2.3" strokeLinejoin="round" />
          <path d="M12 29.5H36M14 34H34" stroke="#9A8361" strokeWidth="2" strokeLinecap="round" />
        </svg>
      );
    case 4:
      return (
        <svg className={className} viewBox="0 0 48 48" fill="none" aria-hidden="true">
          <ellipse cx="24" cy="42" rx="13" ry="2.6" fill="#CBD5E1" />
          <path d="M24 14V9.5" stroke="#78350F" strokeWidth="2.6" strokeLinecap="round" />
          <path d="M24 12.5C27 8.5 32.5 8 35.5 11.2C32.2 14.4 27.6 15 24 12.5Z" fill="#22C55E" stroke="#1E293B" strokeWidth="2" strokeLinejoin="round" />
          <path d="M24 12.5C21.5 9.2 17 9 14.8 11.5C17.5 14 21.2 14.5 24 12.5Z" fill="#4ADE80" stroke="#1E293B" strokeWidth="2" strokeLinejoin="round" />
          <circle cx="24" cy="27.5" r="13.5" fill="#F97316" stroke="#1E293B" strokeWidth="2.4" />
          <path d="M16 22C14.8 24.4 14.6 27.5 15.8 30.2" stroke="#FED7AA" strokeWidth="2.8" strokeLinecap="round" />
          <circle cx="29" cy="23" r="1.2" fill="#EA580C" />
          <circle cx="31.5" cy="27.5" r="1.2" fill="#EA580C" />
          <circle cx="28" cy="32" r="1.2" fill="#EA580C" />
          <circle cx="23.5" cy="34.5" r="1.1" fill="#EA580C" />
        </svg>
      );
    case 5:
      return (
        <svg className={className} viewBox="0 0 48 48" fill="none" aria-hidden="true">
          <ellipse cx="24" cy="42" rx="13" ry="2.5" fill="#CBD5E1" />
          <path d="M28 7L40 12.5M26 11L39 16" stroke="#78350F" strokeWidth="2.2" strokeLinecap="round" />
          <path d="M13.5 18.5C15.5 13 20 11.5 24 11.5C28 11.5 32.5 13 34.5 18.5H13.5Z" fill="#FACC15" stroke="#1E293B" strokeWidth="2.2" strokeLinejoin="round" />
          <path d="M18 15.5C19.5 14 21.5 14 23 15.5C24.5 17 26.5 17 28 15.5" stroke="#CA8A04" strokeWidth="1.8" strokeLinecap="round" />
          <path d="M11.5 19.5H36.5L33 39C32.7 40.5 31.5 41.5 30 41.5H18C16.5 41.5 15.3 40.5 15 39L11.5 19.5Z" fill="#FFF7ED" stroke="#1E293B" strokeWidth="2.4" strokeLinejoin="round" />
          <path d="M12.7 25H35.3L34 33.5H14L12.7 25Z" fill="#EF4444" />
          <path d="M10 18.5H38" stroke="#1E293B" strokeWidth="2.8" strokeLinecap="round" />
          <circle cx="24" cy="29.2" r="2.6" fill="#FDE047" />
        </svg>
      );
    case 6:
      return (
        <svg className={className} viewBox="0 0 48 48" fill="none" aria-hidden="true">
          <ellipse cx="24" cy="41.5" rx="16.5" ry="2.6" fill="#CBD5E1" />
          <path d="M8 21L26 10.5C33 11.8 38.2 15.4 40 21H8Z" fill="#FDE047" stroke="#1E293B" strokeWidth="2.4" strokeLinejoin="round" />
          <path d="M8 21H40V36C40 37.8 38.6 39.2 36.8 39.2H11.2C9.4 39.2 8 37.8 8 36V21Z" fill="#FACC15" stroke="#1E293B" strokeWidth="2.4" strokeLinejoin="round" />
          <circle cx="17.5" cy="29.5" r="3.4" fill="#D97706" />
          <circle cx="28.5" cy="26.5" r="2.6" fill="#D97706" />
          <circle cx="33.5" cy="34" r="2.1" fill="#D97706" />
          <circle cx="25" cy="34.5" r="1.8" fill="#D97706" />
          <ellipse cx="25.5" cy="16.5" rx="3" ry="1.4" fill="#EAB308" />
        </svg>
      );
    case 7:
      return (
        <svg className={className} viewBox="0 0 48 48" fill="none" aria-hidden="true">
          <ellipse cx="24" cy="42" rx="15" ry="2.6" fill="#CBD5E1" />
          <path d="M32 9L35 13L31 15.5L28.5 11.5L32 9Z" fill="#78350F" stroke="#1E293B" strokeWidth="2" strokeLinejoin="round" />
          <path d="M31.5 14C34.5 23 28.5 34.5 14 38.5C10.8 39.4 9 36.5 11.2 34.2C18.5 27.2 24.5 22 27.5 14.5L31.5 14Z" fill="#FACC15" stroke="#1E293B" strokeWidth="2.3" strokeLinejoin="round" />
          <path d="M34 15.5C38.5 24.5 34 36 20 40.5C17.2 41.3 15.8 38.5 18 36.5C25.5 30 30.2 24 31 16L34 15.5Z" fill="#FDE047" stroke="#1E293B" strokeWidth="2.3" strokeLinejoin="round" />
          <path d="M29.2 13.8C27 21.2 21 28 11 31.2C8.4 32 7.5 29 9.5 27.2C15.5 22 21.5 18.2 26 12.8L29.2 13.8Z" fill="#EAB308" stroke="#1E293B" strokeWidth="2.3" strokeLinejoin="round" />
          <path d="M31.5 21C32.2 25.5 30 30.5 25 34.5" stroke="#FEF9C3" strokeWidth="2" strokeLinecap="round" />
        </svg>
      );
    case 8:
      return (
        <svg className={className} viewBox="0 0 48 48" fill="none" aria-hidden="true">
          <ellipse cx="24" cy="42" rx="14.5" ry="2.6" fill="#CBD5E1" />
          <circle cx="24" cy="24.5" r="15" fill="#F59E0B" stroke="#1E293B" strokeWidth="2.4" />
          <path d="M10.5 22C11.5 14.5 17.2 9.5 24 9.5C30.8 9.5 36.5 14.5 37.5 22C36 24.6 33.8 23.2 32.2 25C30.5 26.8 28.8 24.4 26.8 26.2C24.8 28 22.8 25.4 20.5 26.8C18.2 28.2 16.5 24.2 14.2 25.2C12 26.2 10.2 24 10.5 22Z" fill="#F472B6" stroke="#1E293B" strokeWidth="2" strokeLinejoin="round" />
          <circle cx="24" cy="24.5" r="5.2" fill="#FFFFFF" stroke="#1E293B" strokeWidth="2.3" />
          <path d="M17 15.5L19.5 14M28.5 14.5L31 16.5M23.5 13L25.5 13.5M14.5 20L16.5 21M32 20L34 19" stroke="#FEF08A" strokeWidth="2.2" strokeLinecap="round" />
          <path d="M21 15L22 17M30 18.5L28.5 20" stroke="#38BDF8" strokeWidth="2.1" strokeLinecap="round" />
        </svg>
      );
    case 9:
      return (
        <svg className={className} viewBox="0 0 48 48" fill="none" aria-hidden="true">
          <ellipse cx="24" cy="41.5" rx="16" ry="2.4" fill="#CBD5E1" />
          <path d="M35 24L42 15.5V32.5L35 24Z" fill="#0284C7" stroke="#1E293B" strokeWidth="2.3" strokeLinejoin="round" />
          <path d="M20 13.5C23 9.5 28.5 9.8 30 14.5" fill="#38BDF8" stroke="#1E293B" strokeWidth="2.2" strokeLinejoin="round" />
          <path d="M7 24C10.5 15.5 19 12.5 27.5 15C32.5 16.5 35.8 20.2 37.2 24C35.8 27.8 32.5 31.5 27.5 33C19 35.5 10.5 32.5 7 24Z" fill="#38BDF8" stroke="#1E293B" strokeWidth="2.4" strokeLinejoin="round" />
          <path d="M10 26.5C15 31.5 24 32.5 32.5 28.5" stroke="#E0F2FE" strokeWidth="3" strokeLinecap="round" />
          <path d="M18 16.5C16.2 20.5 16.2 27.5 18 31.5" stroke="#0369A1" strokeWidth="2" strokeLinecap="round" />
          <path d="M23.5 19.5C24.8 21.2 24.8 23.8 23.5 25.5M28.2 19.5C29.5 21.2 29.5 23.8 28.2 25.5" stroke="#0369A1" strokeWidth="1.9" strokeLinecap="round" />
          <circle cx="13" cy="22.5" r="2.1" fill="#0F172A" />
          <circle cx="12.3" cy="21.8" r="0.7" fill="#FFFFFF" />
        </svg>
      );
    case 10:
      return (
        <svg className={className} viewBox="0 0 48 48" fill="none" aria-hidden="true">
          <ellipse cx="24" cy="42.2" rx="12.5" ry="2.4" fill="#CBD5E1" />
          <path d="M14 15.5H34L31.2 39.2C31 40.5 29.9 41.5 28.5 41.5H19.5C18.1 41.5 17 40.5 16.8 39.2L14 15.5Z" fill="#FFFFFF" stroke="#1E293B" strokeWidth="2.3" strokeLinejoin="round" />
          <path d="M14.8 22.5H33.2L31.9 33.8H16.1L14.8 22.5Z" fill="#D97706" stroke="#1E293B" strokeWidth="2" strokeLinejoin="round" />
          <ellipse cx="24" cy="28.2" rx="3.4" ry="4.2" fill="#451A03" />
          <path d="M24 24.4C22.8 26.8 25.2 29.5 24 32" stroke="#D97706" strokeWidth="1.3" strokeLinecap="round" />
          <path d="M12 13.5C12 11.8 13.3 10.5 15 10.5H33C34.7 10.5 36 11.8 36 13.5V16H12V13.5Z" fill="#475569" stroke="#1E293B" strokeWidth="2.3" strokeLinejoin="round" />
          <path d="M16 10.5L17.5 7H30.5L32 10.5H16Z" fill="#334155" stroke="#1E293B" strokeWidth="2.2" strokeLinejoin="round" />
        </svg>
      );
    default:
      return (
        <svg className={className} viewBox="0 0 48 48" fill="none" aria-hidden="true">
          <ellipse cx="24" cy="42" rx="16.5" ry="2.5" fill="#CBD5E1" />
          <path d="M7.5 28.5L24 9.5L40.5 28.5C37 36.2 31 39.5 24 39.5C17 39.5 11 36.2 7.5 28.5Z" fill="#16A34A" stroke="#1E293B" strokeWidth="2.4" strokeLinejoin="round" />
          <path d="M10.5 27.5L24 12L37.5 27.5C34.5 33.4 29.8 36 24 36C18.2 36 13.5 33.4 10.5 27.5Z" fill="#DCFCE7" />
          <path d="M12.5 26.5L24 13.2L35.5 26.5C32.8 31.4 28.8 33.8 24 33.8C19.2 33.8 15.2 31.4 12.5 26.5Z" fill="#F43F5E" />
          <ellipse cx="24" cy="21" rx="1.3" ry="2.2" fill="#1E293B" />
          <ellipse cx="19" cy="26.5" rx="1.3" ry="2.1" transform="rotate(18 19 26.5)" fill="#1E293B" />
          <ellipse cx="29" cy="26.5" rx="1.3" ry="2.1" transform="rotate(-18 29 26.5)" fill="#1E293B" />
          <ellipse cx="24" cy="29.2" rx="1.3" ry="2" fill="#1E293B" />
        </svg>
      );
  }
};
