export const destinations = {
  home: ['خانه', 'home'],
  categories: ['خدمات', 'grid'],
  experts: ['متخصصان', 'users'],
  orders: ['پروژه‌ها', 'orders'],
  market: ['بازار مصالح', 'layers'],
  messages: ['پیام‌ها', 'chat'],
  profile: ['پروفایل', 'user'],
  estimate: ['برآورد هزینه', 'calc'],
  ai: ['دستیار پروژه', 'spark'],
};

export const desktopRoutes = ['home', 'orders', 'experts', 'categories', 'market', 'estimate'];
export const mobileRoutes = ['home', 'orders', 'experts', 'messages', 'profile'];

export function sectionFor(page) {
  return ({
    request: 'orders', tracking: 'orders', expert: 'experts',
    cart: 'market', favorites: 'profile', conversation: 'messages',
  })[page] ?? page;
}

export const homeServices = [
  ['orders', 'مدیریت پروژه', 'layers'],
  ['estimate', 'برآورد هزینه', 'calc'],
  ['categories', 'خدمات فنی', 'wrench'],
  ['experts', 'انتخاب متخصص', 'users'],
  ['market', 'تأمین مصالح', 'hardhat'],
  ['ai', 'دستیار پروژه', 'spark'],
  ['request', 'درخواست خدمت', 'orders'],
  ['favorites', 'علاقه‌مندی‌ها', 'heart'],
];
