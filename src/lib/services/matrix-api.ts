import { ServiceError, serviceRequest } from '$lib/services/g2-service';
import { toastActions } from '$lib/stores/toastStore';
import type { MatrixFrame, MatrixStatus, MatrixUpdateRequest } from '$lib/types/matrix';

/**
 * Matrice LED, tramite G2-Service:
 *
 *     GET  /service/matrix   → { enabled, brightness }
 *     POST /service/matrix   ← solo i campi da cambiare   → stato aggiornato
 *     GET  /service/matrix/frame   → quello che la matrice mostra adesso
 */

/** Codici di G2-Service tradotti: i suoi messaggi sono in italiano, l'interfaccia no. */
const MATRIX_MESSAGES: Record<string, string> = {
	VALIDATION_ERROR: 'That value is out of range.',
	INTERNAL_ERROR: 'The printer could not save the LED matrix settings.',
	SERVICE_UNREACHABLE: 'The printer service is not answering.'
};

export function describeMatrixError(error: unknown, fallback: string): string {
	if (error instanceof ServiceError) {
		return MATRIX_MESSAGES[error.code] ?? error.message ?? fallback;
	}
	return fallback;
}

export function fetchMatrixStatus(): Promise<MatrixStatus> {
	return serviceRequest<MatrixStatus>('/matrix');
}

/**
 * `POST /service/matrix`, che risponde con lo stato aggiornato. Il toast di
 * errore lo emette questa funzione, come per il fuso orario.
 */
export async function updateMatrix(request: MatrixUpdateRequest): Promise<MatrixStatus> {
	try {
		return await serviceRequest<MatrixStatus>('/matrix', {
			method: 'POST',
			body: JSON.stringify(request)
		});
	} catch (error) {
		toastActions.error(
			'system',
			"Couldn't change the LED matrix",
			describeMatrixError(error, 'The printer did not accept the change.')
		);
		throw error;
	}
}

/**
 * `GET /service/matrix/frame`, per l'anteprima dal vivo. Niente toast: la pagina
 * lo chiede di continuo, un errore si mostra come anteprima non disponibile.
 */
export function fetchMatrixFrame(): Promise<MatrixFrame> {
	return serviceRequest<MatrixFrame>('/matrix/frame');
}
