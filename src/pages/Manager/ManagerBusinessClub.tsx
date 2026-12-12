import BusinessClubAdmin from '../../components/crm/BusinessClubAdmin';

/** The club page already has its own heading, so no extra header is added here */
export default function ManagerBusinessClub() {
  return (
    <div className="mx-auto max-w-7xl pb-12">
      <BusinessClubAdmin />
    </div>
  );
}
