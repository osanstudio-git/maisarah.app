import { useEffect, useState } from 'react';
import QRCode from 'qrcode';
import { Check, Copy, MessageCircle, Share2 } from 'lucide-react';
import { appUrl, clubUrl } from '../../utils/site';
import { inviteLink } from '../../utils/clubSignIn';
import { waLink } from '../../utils/whatsapp';
import { useTranslation } from 'react-i18next';
import type { ClubMembership } from '../../hooks/useClientAccount';

/**
 * The picture of the card's code. Scanning opens a page that says whether the membership is active
 * (anyone can check it at an event). A card from before club_fixes.sql has no code yet: it opens the staff page as before.
 */
export function useMemberQr(member: ClubMembership): string {
  const [qrImage, setQrImage] = useState('');
  useEffect(() => {
    const url = member.qr_code_token
      ? clubUrl(`/club/card/${encodeURIComponent(member.qr_code_token)}`)
      : appUrl(`/crm/club?member=${encodeURIComponent(member.membership_number)}`);
    QRCode.toDataURL(url, { width: 480, margin: 1 }).then(setQrImage).catch(() => setQrImage(''));
  }, [member.membership_number, member.qr_code_token]);
  return qrImage;
}

/** The member's own link to invite a friend */
export const InviteFriend = ({ member, className = '' }: { member: ClubMembership; className?: string }) => {
  const { i18n } = useTranslation();
  const isAr = i18n.language === 'ar';
  const L = (en: string, ar: string) => (isAr ? ar : en);
  const [copied, setCopied] = useState(false);
  if (!member.referral_code) return null;
  const link = inviteLink(member.referral_code);
  const message = L(
    `Join the Maisarah Business Club with me. It is free: tax updates, workshops and a membership card.\n${link}`,
    `انضم معي إلى نادي ميسرة للأعمال مجاناً: تحديثات ضريبية وورش عمل وبطاقة عضوية.\n${link}`,
  );
  const canShare = typeof navigator !== 'undefined' && typeof navigator.share === 'function';
  const share = () => void navigator.share({ title: L('Maisarah Business Club', 'نادي ميسرة للأعمال'), text: message }).catch(() => undefined);
  const copy = () => void navigator.clipboard.writeText(link).then(() => {
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  });
  return (
    <div className={`rounded-xl border border-gray-200 bg-white p-4 ${className}`}>
      <p className="text-sm font-semibold text-gray-900">{L('Invite a friend', 'ادعُ صديقاً')}</p>
      <p className="mt-0.5 text-sm text-gray-500">{L('Send them your link. When they join and confirm their email, you get 50 points.', 'أرسل له رابطك. عند انضمامه وتأكيد بريده تحصل على 50 نقطة.')}</p>
      <div className="mt-3 flex flex-wrap gap-2">
        <a href={waLink(null, message)} target="_blank" rel="noreferrer" className="flex flex-1 items-center justify-center gap-1.5 rounded-lg bg-[#25D366] px-3 py-2 text-sm font-semibold text-white hover:bg-[#1fb857]">
          <MessageCircle size={15} /> {L('Share on WhatsApp', 'مشاركة بالواتساب')}
        </a>
        {canShare && (
          <button type="button" onClick={share} className="flex flex-1 cursor-pointer items-center justify-center gap-1.5 rounded-lg border border-gray-200 px-3 py-2 text-sm font-semibold text-gray-800 hover:bg-gray-50">
            <Share2 size={15} /> {L('Share', 'مشاركة')}
          </button>
        )}
      </div>
      <button type="button" onClick={copy} className="mt-3 flex w-full cursor-pointer items-center justify-between gap-2 rounded-lg border border-gray-200 px-3 py-2 text-sm hover:bg-gray-50">
        <bdi dir="ltr" className="font-semibold text-gray-900">{member.referral_code}</bdi>
        <span className="flex items-center gap-1.5 text-gray-600">
          {copied ? <Check size={14} className="text-emerald-600" /> : <Copy size={14} />}
          {copied ? L('Copied', 'تم النسخ') : L('Copy link', 'نسخ الرابط')}
        </span>
      </button>
    </div>
  );
};

/** The membership card with its code, and the member's own invite link. */
export const DigitalClubCard = ({ member }: { member: ClubMembership }) => {
  const { i18n } = useTranslation();
  const isAr = i18n.language === 'ar';
  const L = (en: string, ar: string) => (isAr ? ar : en);
  const [copied, setCopied] = useState(false);
  const qrImage = useMemberQr(member);

  const copyNumber = () => void navigator.clipboard.writeText(member.membership_number).then(() => {
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  });

  return (
    <div className="space-y-3">
      <div className="overflow-hidden rounded-xl border border-gray-200 bg-white">
        <div className="bg-[#A11212] p-5 text-white">
          <p className="text-xs text-white/80">{L('Maisarah Business Club', 'نادي ميسرة للأعمال')}</p>
          <p className="mt-3 break-words text-lg font-semibold">{member.full_name}</p>
          {member.company_name && <p className="break-words text-sm text-white/80">{member.company_name}</p>}
          <dl className="mt-4 flex flex-wrap justify-between gap-3 text-sm">
            <div>
              <dt className="text-xs text-white/80">{L('Member number', 'رقم العضوية')}</dt>
              <dd className="flex items-center gap-1 font-semibold">
                <bdi dir="ltr">{member.membership_number}</bdi>
                <button type="button" onClick={copyNumber} aria-label={L('Copy member number', 'نسخ رقم العضوية')} className="cursor-pointer rounded p-1 text-white/80 hover:bg-white/10">
                  {copied ? <Check size={14} /> : <Copy size={14} />}
                </button>
              </dd>
            </div>
            <div>
              <dt className="text-xs text-white/80">{L('Points', 'النقاط')}</dt>
              <dd className="font-semibold">{member.loyalty_points.toLocaleString('en')}</dd>
            </div>
          </dl>
        </div>
        <div className="flex items-center gap-4 p-4 text-gray-700">
          {qrImage && <img src={qrImage} alt={member.membership_number} className="h-28 w-28 shrink-0" />}
          <p className="text-sm">{L('Show this code to our team at events.', 'أظهر هذا الرمز لفريقنا في الفعاليات.')}</p>
        </div>
      </div>

      <InviteFriend member={member} />
    </div>
  );
};

export default DigitalClubCard;
