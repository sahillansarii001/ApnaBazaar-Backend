import {
  calculateCommissionSplit,
  paiseToRupees,
  roundRupees,
  sumRupees,
  toPaise,
} from '@/utils/money';
import { extractInitials, maskPhoneNumber, normalizeIndianPhone } from '@/utils/phone';
import {
  hashQrToken,
  issueSignedQrToken,
  renderQrCodeDataUrl,
  verifySignedQrStructure,
} from '@/utils/qrTokens';
import {
  canTransitionOrderStatus,
  mapOrderStatusToCustomerLabel,
  ROLE_ENUM_TO_CLIENT_SLUG,
  VALID_ORDER_TRANSITIONS,
} from '@/constants/domainRules';
import {
  buildDefaultGroupDiscountTiers,
  resolveTierPriceForQuantity,
  validateCustomGroupTiers,
} from '@/modules/groups/groups.service';
import { calculateHaversineKm } from '@/integrations/maps/googleMapsAdapter';
import {
  generatePaymentSignature,
  verifyRazorpayPaymentSignature,
} from '@/integrations/razorpay/razorpayAdapter';
import {
  formatInitials,
  formatRupees,
  formatUnitRate,
  clampPercentage,
} from '../../Client/src/utils/formatters';
import {
  BUILDING_DELIVERY_FEE,
  calculateCartBillSummary,
  findRegularCartItem,
  groupCartItemsByShop,
} from '../../Client/src/features/customer/utils/cartPricing';

describe('Money utilities (paise arithmetic)', () => {
  it('rounds rupees without IEEE-754 drift', () => {
    expect(roundRupees(1.005)).toBe(1.01);
    expect(roundRupees(665.555)).toBe(665.56);
    expect(roundRupees(0)).toBe(0);
  });

  it('converts between rupees and paise', () => {
    expect(toPaise(665.5)).toBe(66550);
    expect(paiseToRupees(66550)).toBe(665.5);
    expect(toPaise(0.1 + 0.2)).toBe(30);
  });

  it('sums rupee lists safely', () => {
    expect(sumRupees([0.1, 0.2])).toBe(0.3);
    expect(sumRupees([550, 180, 55])).toBe(785);
  });

  it('splits platform commission and vendor net amount', () => {
    expect(calculateCommissionSplit(550, 0.04)).toEqual({
      platformCommission: 22,
      netAmount: 528,
    });
    expect(calculateCommissionSplit(0, 0.04)).toEqual({
      platformCommission: 0,
      netAmount: 0,
    });
  });
});

describe('Phone utilities', () => {
  it('normalizes Indian phone numbers to E.164', () => {
    expect(normalizeIndianPhone('9845012345')).toBe('+919845012345');
    expect(normalizeIndianPhone('+91 98450 12345')).toBe('+919845012345');
    expect(normalizeIndianPhone('919845012345')).toBe('+919845012345');
  });

  it('masks phone numbers for privacy-safe displays', () => {
    expect(maskPhoneNumber('+919845012345')).toBe('+91 98450 ••345');
    expect(maskPhoneNumber('123')).toBe('123');
  });

  it('extracts initials from names', () => {
    expect(extractInitials('Sahil Verma')).toBe('SV');
    expect(extractInitials('Admin')).toBe('AD');
    expect(extractInitials('   ')).toBe('AB');
  });
});

describe('QR token signing (ABQR1)', () => {
  it('issues a signed token that verifies cleanly', () => {
    const issued = issueSignedQrToken();
    expect(issued.rawToken.startsWith('ABQR1.')).toBe(true);
    expect(issued.rawToken.split('.')).toHaveLength(3);
    expect(verifySignedQrStructure(issued.rawToken)).toBe(true);
    expect(issued.tokenHash).toBe(hashQrToken(issued.rawToken));
    expect(issued.tokenPrefix).toBe(issued.rawToken.slice(0, 14));
  });

  it('rejects forged, tampered and malformed tokens', () => {
    const issued = issueSignedQrToken();
    const [version, payload, signature] = issued.rawToken.split('.');
    expect(verifySignedQrStructure(`${version}.${payload}.AAAA${signature.slice(4)}`)).toBe(
      false
    );
    expect(verifySignedQrStructure('ABQR1.only-two-parts')).toBe(false);
    expect(verifySignedQrStructure(`ABQR2.${payload}.${signature}`)).toBe(false);
    expect(verifySignedQrStructure('')).toBe(false);
  });

  it('produces unique tokens on each call', () => {
    const first = issueSignedQrToken();
    const second = issueSignedQrToken();
    expect(first.rawToken).not.toBe(second.rawToken);
    expect(first.tokenHash).not.toBe(second.tokenHash);
  });

  it('renders a QR data URL image', async () => {
    const dataUrl = await renderQrCodeDataUrl('ABQR1.test.token');
    expect(dataUrl.startsWith('data:image/png;base64,')).toBe(true);
  });
});

describe('Order status domain rules', () => {
  it('allows valid forward transitions and blocks invalid jumps', () => {
    expect(canTransitionOrderStatus('CONFIRMED', 'PREPARING')).toBe(true);
    expect(canTransitionOrderStatus('CONFIRMED', 'CANCELLED')).toBe(true);
    expect(canTransitionOrderStatus('PREPARING', 'READY_FOR_PICKUP')).toBe(true);
    expect(canTransitionOrderStatus('DELIVERED', 'CONFIRMED')).toBe(false);
    expect(canTransitionOrderStatus('CANCELLED', 'DELIVERED')).toBe(false);
    expect(canTransitionOrderStatus('PICKED_UP', 'PREPARING')).toBe(false);
  });

  it('treats same-status transitions as no-op allowed', () => {
    expect(canTransitionOrderStatus('CONFIRMED', 'CONFIRMED')).toBe(true);
    expect(canTransitionOrderStatus('DELIVERED', 'DELIVERED')).toBe(true);
  });

  it('defines terminal states with no outgoing transitions', () => {
    expect(VALID_ORDER_TRANSITIONS.REFUNDED).toEqual([]);
    expect(VALID_ORDER_TRANSITIONS.DELIVERED).toEqual(['REFUND_PENDING']);
  });

  it('maps backend order statuses to customer-facing labels', () => {
    expect(mapOrderStatusToCustomerLabel('PENDING_PAYMENT')).toBe('Pending Payment');
    expect(mapOrderStatusToCustomerLabel('ACCEPTED')).toBe('Preparing');
    expect(mapOrderStatusToCustomerLabel('ASSIGNED_FOR_DELIVERY')).toBe('Ready for Pickup');
    expect(mapOrderStatusToCustomerLabel('PICKED_UP')).toBe('Out for Delivery');
    expect(mapOrderStatusToCustomerLabel('DELIVERED')).toBe('Delivered');
    expect(mapOrderStatusToCustomerLabel('REFUNDED')).toBe('Cancelled');
    expect(mapOrderStatusToCustomerLabel('UNKNOWN')).toBe('Pending Payment');
  });

  it('maps all five roles to client slugs', () => {
    expect(ROLE_ENUM_TO_CLIENT_SLUG).toEqual({
      CUSTOMER: 'customer',
      VENDOR: 'vendor',
      DELIVERY_PARTNER: 'delivery',
      SUPER_ADMIN: 'super-admin',
      BUILDING_ADMIN: 'building-admin',
    });
  });
});

describe('Group deal tier resolution', () => {
  const tiers = [
    { minQuantity: 1, pricePerUnit: 600 },
    { minQuantity: 10, pricePerUnit: 550 },
    { minQuantity: 20, pricePerUnit: 440 },
  ];

  it('returns the highest unlocked tier price', () => {
    expect(resolveTierPriceForQuantity(tiers, 5, 600)).toBe(600);
    expect(resolveTierPriceForQuantity(tiers, 10, 600)).toBe(550);
    expect(resolveTierPriceForQuantity(tiers, 19, 600)).toBe(550);
    expect(resolveTierPriceForQuantity(tiers, 20, 600)).toBe(440);
    expect(resolveTierPriceForQuantity(tiers, 50, 600)).toBe(440);
  });

  it('breaks ties deterministically by lowest price when minQuantity matches', () => {
    const tiedTiers = [
      { minQuantity: 1, pricePerUnit: 600 },
      { minQuantity: 20, pricePerUnit: 495 },
      { minQuantity: 20, pricePerUnit: 440 },
    ];
    expect(resolveTierPriceForQuantity(tiedTiers, 20, 600)).toBe(440);
  });

  it('builds contiguous strictly increasing tiers for target quantities 10, 20 and 25', () => {
    for (const targetQuantity of [10, 20, 25]) {
      const generated = buildDefaultGroupDiscountTiers({
        targetQuantity,
        unitLabel: 'kg',
        regularPrice: 600,
        sellingPrice: 550,
      });
      expect(generated).toHaveLength(4);
      expect(generated[0].minQuantity).toBe(1);
      expect(generated[3].minQuantity).toBe(targetQuantity);
      expect(generated[3].maxQuantity).toBeUndefined();

      for (let i = 0; i < generated.length - 1; i += 1) {
        const curr = generated[i];
        const next = generated[i + 1];
        expect(curr.maxQuantity).toBeDefined();
        expect(curr.minQuantity).toBeLessThanOrEqual(curr.maxQuantity!);
        expect(next.minQuantity).toBe(curr.maxQuantity! + 1);
      }

      expect(resolveTierPriceForQuantity(generated, targetQuantity, 600)).toBe(440);
    }
  });

  it('rejects colliding, overlapping or inverted custom tiers', () => {
    expect(() =>
      validateCustomGroupTiers([
        { rangeLabel: '10-5', minQuantity: 10, maxQuantity: 5, pricePerUnit: 500 },
      ])
    ).toThrow();
    expect(() =>
      validateCustomGroupTiers([
        { rangeLabel: '1-10', minQuantity: 1, maxQuantity: 10, pricePerUnit: 600 },
        { rangeLabel: '10+', minQuantity: 10, pricePerUnit: 500 },
      ])
    ).toThrow();
    expect(() =>
      validateCustomGroupTiers([
        { rangeLabel: '10-19', minQuantity: 10, maxQuantity: 19, pricePerUnit: 500 },
        { rangeLabel: '10+', minQuantity: 10, pricePerUnit: 450 },
      ])
    ).toThrow();
  });

  it('falls back to regular price when below all tiers', () => {
    expect(resolveTierPriceForQuantity([], 50, 600)).toBe(600);
  });
});

describe('Haversine distance helper', () => {
  it('returns 0 for identical coordinates', () => {
    expect(
      calculateHaversineKm(
        { latitude: 12.97, longitude: 77.64 },
        { latitude: 12.97, longitude: 77.64 }
      )
    ).toBe(0);
  });

  it('returns a plausible distance between shops and building', () => {
    const km = calculateHaversineKm(
      { latitude: 12.9784, longitude: 77.6408 },
      { latitude: 12.9748, longitude: 77.6416 }
    );
    expect(km).toBeGreaterThan(0);
    expect(km).toBeLessThan(2);
  });
});

describe('Razorpay signature helpers', () => {
  it('accepts a valid payment signature and rejects a tampered one', () => {
    const signature = generatePaymentSignature('order_123', 'pay_456');
    expect(
      verifyRazorpayPaymentSignature({
        razorpayOrderId: 'order_123',
        razorpayPaymentId: 'pay_456',
        razorpaySignature: signature,
      })
    ).toBe(true);
    expect(
      verifyRazorpayPaymentSignature({
        razorpayOrderId: 'order_123',
        razorpayPaymentId: 'pay_456',
        razorpaySignature: '0'.repeat(signature.length),
      })
    ).toBe(false);
  });
});

describe('Client pure presentation helpers', () => {
  it('formats rupees in Indian grouping', () => {
    expect(formatRupees(1234)).toBe('₹1,234');
    expect(formatRupees(-50)).toBe('−₹50');
    expect(formatRupees(1234.5, true)).toBe('₹1,234.50');
    expect(formatUnitRate(55, 'pack')).toBe('₹55/pack');
  });

  it('formats initials and clamps progress percentages', () => {
    expect(formatInitials('Priya Nair')).toBe('PN');
    expect(formatInitials('Admin')).toBe('AD');
    expect(formatInitials('')).toBe('AB');
    expect(clampPercentage(5, 10)).toBe(50);
    expect(clampPercentage(15, 10)).toBe(100);
    expect(clampPercentage(5, 0)).toBe(0);
  });
});

describe('Client cart pricing helpers', () => {
  const cartItems = [
    {
      id: 'c1',
      productId: 'p1',
      shopId: 'shop1',
      name: 'Rice',
      unitDetail: '1 kg',
      unitPrice: 550,
      regularUnitPrice: 600,
      quantity: 1,
      isGroupDeal: false,
      imageKey: 'basmatiRice',
    },
    {
      id: 'c2',
      productId: 'p3',
      shopId: 'shop2',
      name: 'Tomatoes',
      unitDetail: '1 kg',
      unitPrice: 90,
      regularUnitPrice: 100,
      quantity: 2,
      isGroupDeal: false,
      imageKey: 'freshTomatoes',
    },
  ] as any[];

  it('computes bill summary, savings and delivery fee', () => {
    const summary = calculateCartBillSummary(cartItems);
    expect(summary).toEqual({
      regularSubtotal: 800,
      groupSavings: 70,
      deliveryFee: BUILDING_DELIVERY_FEE,
      finalTotal: 745,
      shopCount: 2,
      totalItemsCount: 2,
    });
  });

  it('returns an empty summary for an empty cart', () => {
    expect(calculateCartBillSummary([])).toEqual({
      regularSubtotal: 0,
      groupSavings: 0,
      deliveryFee: 0,
      finalTotal: 0,
      shopCount: 0,
      totalItemsCount: 0,
    });
  });

  it('groups items by shop with sequential package labels', () => {
    const groups = groupCartItemsByShop(cartItems, [
      { id: 'shop1', name: 'Sharma Grocery', distanceKm: 0.4 } as any,
    ]);
    expect(groups).toHaveLength(2);
    expect(groups[0].shopName).toBe('Sharma Grocery');
    expect(groups[0].packageLabel).toBe('Package #1');
    expect(groups[1].shopName).toBe('Local Kirana');
    expect(groups[1].packageLabel).toBe('Package #2');
  });

  it('finds only the regular cart item for a product/shop pair', () => {
    expect(findRegularCartItem(cartItems, 'p1', 'shop1')?.id).toBe('c1');
    expect(findRegularCartItem(cartItems, 'p1', 'shop2')).toBeUndefined();
  });
});
