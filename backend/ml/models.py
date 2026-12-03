import torch
from torch import nn

class ConsumptionLSTM(nn.Module):
    def __init__(self, input_size=4, hidden_size=48, horizon=24):
        super().__init__()
        self.lstm = nn.LSTM(input_size, hidden_size, num_layers=2, batch_first=True, dropout=0.15)
        self.head = nn.Sequential(nn.Linear(hidden_size, 48), nn.ReLU(), nn.Linear(48, horizon))
    def forward(self, x):
        out, _ = self.lstm(x)
        return self.head(out[:, -1, :])

class UsageAutoencoder(nn.Module):
    def __init__(self, window=24):
        super().__init__()
        self.encoder = nn.Sequential(nn.Linear(window, 16), nn.ReLU(), nn.Linear(16, 8), nn.ReLU())
        self.decoder = nn.Sequential(nn.Linear(8, 16), nn.ReLU(), nn.Linear(16, window))
    def forward(self, x):
        return self.decoder(self.encoder(x))
