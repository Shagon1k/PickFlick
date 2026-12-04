import { resolveLoginErrorMessage } from '../login-errors';

describe('resolveLoginErrorMessage', () => {
    it('should map operational callback codes without rendering provider error text', () => {
        expect(resolveLoginErrorMessage('REGISTRATION_CLOSED')).toContain(
            'New registrations are currently closed',
        );
        expect(resolveLoginErrorMessage('MAINTENANCE_MODE')).toContain('during maintenance');
        expect(resolveLoginErrorMessage('<script>provider body</script>')).toBe(
            'Sign-in could not be completed safely. Please try again.',
        );
    });
});
