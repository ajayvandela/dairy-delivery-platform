// The admin shares the app's palette: night ink, milk white, marigold for attention,
// leaf for delivered, chilli for missed. Bricolage Grotesque for headings and numbers.
import { createTheme } from '@mantine/core';

// Mantine needs 10 shades per colour; shade 6 is the one used for filled buttons and text.
const ink = ['#eef2f8', '#d9e0ec', '#b0bed6', '#8599bf', '#6279ab', '#4b649d', '#1B2A4A', '#172440', '#121d35', '#0d1629'];
const marigold = ['#fff8eb', '#fdf1dc', '#fbe0b0', '#f8ce80', '#f5bd58', '#f3b244', '#F2A93B', '#d8922a', '#c08020', '#a66b12'];
const leaf = ['#e9f6ef', '#e3f2ea', '#bfe2cd', '#97d0ad', '#75c192', '#5fb781', '#2F8F5B', '#277c4e', '#1f6a42', '#155634'];
const chilli = ['#fdeeec', '#fbe8e6', '#f2c3be', '#e99a92', '#e1776d', '#db6156', '#C8453B', '#b03a31', '#9b3129', '#842720'];

export const palette = {
  ink: ink[6], milk: '#F3F6FA', marigold: marigold[6], leaf: leaf[6], chilli: chilli[6], slate: '#5B6B82', line: '#DCE3EC',
};

export const theme = createTheme({
  colors: { ink, marigold, leaf, chilli },
  primaryColor: 'ink',
  primaryShade: 6,
  autoContrast: true,
  fontFamily: '-apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif',
  headings: { fontFamily: '"Bricolage Grotesque", sans-serif', fontWeight: '600' },
  defaultRadius: 'md',
  components: {
    Button: { defaultProps: { radius: 'md' } },
    Table: { defaultProps: { verticalSpacing: 'sm', highlightOnHover: true } },
  },
});
