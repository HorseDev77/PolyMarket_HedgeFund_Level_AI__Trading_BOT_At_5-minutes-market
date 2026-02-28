# Model Trainer (Python)

Separate scripts:

- `train_wallet_model.py`
- `train_momentum_model.py`
- `train_ensemble_model.py`

Requirements: time-based split, walk-forward validation, save .pkl, compute AUC/logloss, calibrate, store in models_registry, mark active=true. Only one active version per model type. Never retrain inside live engine.
