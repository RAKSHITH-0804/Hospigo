import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { useState } from 'react';
import {
  CounterCustomerBox,
  EMPTY_CUSTOMER,
  type CustomerState,
} from '@/components/pharmacy/counter/counter-customer';
import { staffCopy } from '@/config/staff-copy';

const getMock = jest.fn();
jest.mock('@/lib/pharmacy/billing-api', () => ({
  billingGet: (...a: unknown[]) => getMock(...a),
}));

const copy = staffCopy.pharmacy.billing.counter.customer;
const extras = staffCopy.pharmacy.billing.counter.extras;

const person = (id: string, name: string, customerType: string) => ({
  id,
  name,
  customerType,
  phone: null,
  creditAllowed: customerType === 'STAFF',
  creditLimitPaise: null,
});

function Harness(props: Partial<React.ComponentProps<typeof CounterCustomerBox>>) {
  const [value, setValue] = useState<CustomerState>(EMPTY_CUSTOMER);
  return (
    <CounterCustomerBox
      value={value}
      onChange={setValue}
      canPickCustomer
      canCoupon
      canBillDiscount
      canDepartment
      {...props}
    />
  );
}

beforeEach(() => {
  getMock.mockReset();
  getMock.mockResolvedValue({
    ok: true,
    data: {
      items: [
        person('c1', 'Kavitha Nayak', 'STAFF'),
        person('c2', 'Ravi Kumar', 'WALK_IN'),
        person('c3', 'Bed 12 patient', 'IPD'),
      ],
    },
  });
});

describe('the customer box: a three-way switch', () => {
  it('starts on Walk-in: only the name and phone show, no customer search', () => {
    render(<Harness />);
    expect(screen.getByLabelText(copy.walkIn)).toBeTruthy();
    expect(screen.getByLabelText(copy.phone)).toBeTruthy();
    expect(screen.queryByTestId('pb-customer-search')).toBeNull();
    expect(screen.getByRole('button', { name: copy.modes.walkin, pressed: true })).toBeTruthy();
  });

  it('Saved customer shows only the search (no walk-in fields) and lists the saved people, not staff or IPD', async () => {
    render(<Harness />);
    fireEvent.click(screen.getByRole('button', { name: copy.modes.saved }));
    expect(screen.queryByLabelText(copy.walkIn)).toBeNull();
    fireEvent.change(screen.getByTestId('pb-customer-search'), { target: { value: 'ra' } });
    await waitFor(() => expect(screen.getAllByTestId('pb-customer-result')).toHaveLength(1));
    expect(screen.getByText('Ravi Kumar')).toBeTruthy();
    expect(screen.queryByText('Kavitha Nayak')).toBeNull();
  });

  it('Staff or IPD lists the people who may buy on credit', async () => {
    render(<Harness />);
    fireEvent.click(screen.getByRole('button', { name: copy.modes.staff }));
    fireEvent.change(screen.getByTestId('pb-customer-search'), { target: { value: 'ka' } });
    await waitFor(() => expect(screen.getAllByTestId('pb-customer-result')).toHaveLength(2));
    expect(screen.getByText('Kavitha Nayak')).toBeTruthy();
    expect(screen.getByText('Bed 12 patient')).toBeTruthy();
    expect(screen.queryByText('Ravi Kumar')).toBeNull();
  });

  it('switching clears the chosen customer; Doctor, Coupon and Discount stay in every mode', async () => {
    render(<Harness />);
    fireEvent.click(screen.getByRole('button', { name: copy.modes.staff }));
    fireEvent.change(screen.getByTestId('pb-customer-search'), { target: { value: 'ka' } });
    fireEvent.click((await screen.findAllByTestId('pb-customer-result'))[0]!);
    expect(screen.getByTestId('pb-customer-picked')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: copy.modes.walkin }));
    expect(screen.queryByTestId('pb-customer-picked')).toBeNull();
    for (const label of [copy.doctor, extras.coupon, extras.billDiscount]) {
      expect(screen.getByLabelText(label)).toBeTruthy();
    }
  });

  it('a person without the customer right has no switch, only the walk-in fields', () => {
    render(<Harness canPickCustomer={false} />);
    expect(screen.queryByRole('button', { name: copy.modes.saved })).toBeNull();
    expect(screen.getByLabelText(copy.walkIn)).toBeTruthy();
  });

  it('the department checkbox sits on the same line as its label, with the help under it', () => {
    render(<Harness />);
    const line = screen
      .getByRole('checkbox', { name: extras.department })
      .closest('.check-field-line')!;
    expect(line.textContent).toContain(extras.department);
    expect(document.querySelector('.check-field-help')!.textContent).toBe(extras.departmentHint);
  });
});
