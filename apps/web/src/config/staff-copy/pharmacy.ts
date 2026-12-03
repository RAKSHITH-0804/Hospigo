/** Staff copy of the Pharmacy module. Add its words here (and nowhere else); staff-copy/index.ts wires them in. */
export const pharmacyCopy = {
  home: {
    title: 'Pharmacy',
    description: 'Stock, prescriptions and sales of this branch.',
    emptyTitle: 'Pharmacy is switched on for this branch',
    emptyDescription:
      'Medicines, stock and the prescription inbox arrive in the next steps. There is nothing to do here yet.',
    noAccessTitle: 'No Pharmacy access',
    noAccessDescription: 'Your role has no Pharmacy permission. Ask your administrator.',
  },
} as const;
