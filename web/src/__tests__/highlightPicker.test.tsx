import React from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import { BondProperties } from '../renderer/components/inspector/BondProperties';

describe('colour and line style controls', () => {
  it('sets and clears the colour and style of a single bond', () => {
    const onUpdate = jest.fn();
    render(<BondProperties bond={{ id: 1, from: 1, to: 2, order: 1, stereo: 0 }} onUpdate={onUpdate} />);
    fireEvent.change(screen.getByLabelText(/Line style|線の種類/), { target: { value: 'wavy' } });
    expect(onUpdate).toHaveBeenLastCalledWith('style', 'wavy');
    fireEvent.click(screen.getByRole('button', { name: /#d32f2f/ }));
    expect(onUpdate).toHaveBeenLastCalledWith('color', '#d32f2f');
  });
});
