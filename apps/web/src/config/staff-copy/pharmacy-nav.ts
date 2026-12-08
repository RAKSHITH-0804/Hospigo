/** The Pharmacy sub-menu in the sidebar and the one plain line each Pharmacy page shows under its title. */
export const pharmacyNavCopy = {
  /** The small labels over the groups of the sub-menu. */
  groups: {
    sell: 'Sell',
    stock: 'Stock',
    lists: 'Lists',
    money: 'Money',
    reports: 'Reports',
  } as Record<string, string>,
  items: {
    dashboard: 'Dashboard',
    inbox: 'Prescriptions',
    newSale: 'New sale',
    bills: 'Bills',
    returns: 'Returns',
    stock: 'Stock',
    opening: 'Opening stock',
    orders: 'Purchase orders',
    transfers: 'Transfers',
    changes: 'Stock changes',
    department: 'To departments',
    medicines: 'Medicines',
    suppliers: 'Suppliers',
    customers: 'Customers',
    offers: 'Offers',
    dues: 'Dues',
    reports: 'Reports',
  } as Record<string, string>,
  subMenuLabel: 'Pharmacy menu',
  expand: 'Show the Pharmacy menu',
  collapse: 'Hide the Pharmacy menu',
  rxBadge: '{count} prescriptions waiting',
  /** One line under the title of each page: what the page is for. */
  purpose: {
    inbox:
      'Prescriptions the doctors have completed at this branch. You only read them here; the doctor’s record never changes. Open one to give the medicines and make the bill.',
    bills: 'The bills made at this branch. Open one to see it, print it again or take items back.',
    returns: 'Credit notes: medicines that were taken back from a bill.',
    stock:
      'What is on the shelf at this branch, batch by batch. Receive goods, correct a batch with a reason and see what is low or expiring.',
    opening:
      'Use this once, when you start. Tell Hospigo what is already on your shelves so the stock on screen matches the real shelf. It can be done once per branch and financial year.',
    orders: 'Orders sent to suppliers. When the goods arrive, receive them against the order.',
    transfers: 'Medicines sent to, or received from, another branch of this hospital.',
    changes:
      'Write-offs, expired stock, returns to suppliers and stock counts. Every change keeps its reason.',
    department:
      'Medicines given to a hospital department (OT, a ward). They leave the stock without a bill to a patient.',
    medicines:
      'The medicine list: name, pack, GST rate and reorder level. Set a GST rate on every medicine before it can be sold.',
    suppliers: 'The companies you buy from. You need a supplier to receive goods.',
    customers:
      'People the pharmacy bills again and again: patients, staff and saved walk-ins. Credit is set here.',
    offers: 'Offers and coupon codes that take money off a bill.',
    dues: 'Money that customers still owe the pharmacy. Take a payment here.',
    reports: 'Sales, GST, returns, discounts and stock value for a range of days.',
  } as Record<string, string>,
  changeInSettings: 'Change in Settings',
} as const;
