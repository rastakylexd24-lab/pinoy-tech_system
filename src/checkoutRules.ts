type StockItem = {id:string; stock:number; components?:string[]; eligible?:boolean};
export const availability = (products: StockItem[], cart: string[]) => {
  const demand: Record<string, number> = {};
  for (const id of cart) {
    const product = products.find(p => p.id === id);
    if (!product) return null;
    for (const part of product.components ?? [id]) demand[part] = (demand[part] ?? 0) + 1;
  }
  return Object.entries(demand).every(([id, qty]) => (products.find(p => p.id === id)?.stock ?? 0) >= qty) ? demand : null;
};

export function addSelection(products: StockItem[], cart: string[], id: string, quantity: number, installation: boolean) {
  const product = products.find(item=>item.id===id);
  if (!product || product.stock <= 0 || !availability(products,[id])) return {error:"This product is out of stock or unavailable."} as const;
  if (!Number.isSafeInteger(quantity) || quantity < 1) return {error:"Choose a whole-number quantity of at least one."} as const;
  if (installation && !product.eligible) return {error:"Professional installation is not available for this product."} as const;
  if (quantity > product.stock) return {error:`Only ${product.stock} available. Choose a smaller quantity.`} as const;
  const ids = [...cart,...Array<string>(quantity).fill(id)];
  if (!availability(products,ids)) return {error:"Not enough stock for this quantity and the items already in your cart. Reduce the quantity or review your cart."} as const;
  return {ids} as const;
}

export const DELIVERY = {
  Standard: { fee: 0, days: [4, 6] },
  Express: { fee: 149, days: [2, 3] },
};
export const PAYMENTS = [
  ["Cash on Delivery", "Pay when your order arrives."],
  ["GCash", "Awaiting payment until confirmed."],
] as const;
export type PaymentMethod = typeof PAYMENTS[number][0];
export const isPaymentMethod = (method?:string):method is PaymentMethod => PAYMENTS.some(([name])=>name===method);
export const paymentLabel = (method?:string) => isPaymentMethod(method) ? method : method ? "Retired payment method" : "Not recorded";
export type CheckoutDetails = { payment: string; delivery: keyof typeof DELIVERY; fee: number; contact: { name: string; email: string; mobile: string; type: string }; address: { street: string; barangay: string; city: string; province: string; zip: string }; installation?: { date: string; slot: string; property: string; notes: string } };

export const SLOTS = ["9:00 AM – 12:00 PM", "1:00 PM – 4:00 PM", "4:00 PM – 6:00 PM"];
export const PROPERTIES = ["Homeowner", "Condo Resident", "Small Business"];
export const localDate = (date: Date) => new Date(date.getTime() - date.getTimezoneOffset() * 60000).toISOString().slice(0,10);
export const firstInstallationDate = (now:Date, method:keyof typeof DELIVERY) => localDate(new Date(now.getFullYear(),now.getMonth(),now.getDate()+DELIVERY[method].days[1]));
export const initialPayment = (method?:string) => method === "Cash on Delivery" ? "Due on delivery" : method === "GCash" ? "Awaiting payment" : "Not recorded";
export const paymentStatus = (order:{checkout?:CheckoutDetails; paid?:boolean; status?:string}) => {
  if (order.checkout?.payment === "Cash on Delivery" && (order.status === "To Pay" || order.status === "To Ship" || order.status === "Processing")) {
    return "Due on delivery";
  }
  return order.paid ? "Paid" : initialPayment(order.checkout?.payment);
};
export function validateCheckout(details:CheckoutDetails, eligible:boolean, occupied:CheckoutDetails["installation"][], now:Date) {
  if (!Object.prototype.hasOwnProperty.call(DELIVERY, details.delivery) || !isPaymentMethod(details.payment)) return "Select a valid delivery and payment method.";
  if (details.fee !== DELIVERY[details.delivery].fee) return "The delivery fee changed. Review your order and try again.";
  if (![details.contact.name, details.address.street, details.address.barangay, details.address.city, details.address.province].every(value=>value.trim()) || !["Individual","Business"].includes(details.contact.type)) return "Complete your customer and delivery details.";
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(details.contact.email) || !/^\+?\d{9,15}$/.test(details.contact.mobile.replace(/ /g,"")) || !/^\d{4}$/.test(details.address.zip)) return "Check your email, contact number, and four-digit ZIP code.";
  const request = details.installation;
  if (!request) return;
  if (!eligible) return "Professional installation is not available for these products.";
  if (!/^\d{4}-\d{2}-\d{2}$/.test(request.date) || request.date < firstInstallationDate(now,details.delivery) || !Number.isFinite(Date.parse(request.date)) || new Date(request.date).toISOString().slice(0,10) !== request.date || !SLOTS.includes(request.slot) || !PROPERTIES.includes(request.property)) return "Choose a valid installation date on or after the latest estimated delivery, and select a time slot and property type.";
  if (occupied.some(other=>other?.date===request.date && other?.slot===request.slot)) return "That installation slot is already requested. Choose another slot.";
}
